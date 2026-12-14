// Voice notes → reaction clips (data/reactions.ts). Splits each recording at its pauses, every
// phrase one more clip for the moment, cleaned up:
//
//   rumble and hiss off, the room's hum taken out, a little boxiness cut, a little presence,
//   compressed, then every clip brought to one loudness under a limiter.
//
// Dry: the space around a clip (a room, sometimes an echo) is the game's, new on every play
// (data/reactions.ts `voice.space`).
//
// Written to src/audio/voice/<pack>/<moment>/<moment>-<n>.mp3, numbered on from the clips already
// there. --whole keeps each recording as one clip (a noise with gaps in it), only trimmed. Needs
// ffmpeg on the PATH, or named in FFMPEG (an Intel build won't launch from an arm64 Node: point
// it at the native one).
//
//   FFMPEG=/opt/homebrew/bin/ffmpeg node scripts/voice-lines.mjs meme/great-shot ~/Downloads/voice-note.m4a

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const MOMENTS = ['great-shot', 'took-a-hit', 'they-low', 'you-low', 'wrecked-them', 'got-wrecked']
const ROOT = resolve(import.meta.dirname, '../src/audio/voice')

/** Phrase finding: 20 ms frames louder than `voice` dB RMS, pauses shorter than `pause` s bridged. */
const SPLIT = { frame: 0.02, voice: -35, pause: 0.35, shortest: 0.3, before: 0.06, after: 0.18 }
/** Loudness every clip is brought to (LUFS), and the limiter's ceiling (dBFS). */
const LOUDNESS = -14
const CEILING = -1

const VOICE = [
    'aformat=sample_fmts=fltp:channel_layouts=mono',
    'highpass=f=90:poles=2',
    'lowpass=f=9500',
    'afftdn=nr=12:nf=-48:tn=1',
    'equalizer=f=300:t=q:w=1:g=-2',
    'equalizer=f=2500:t=q:w=1.2:g=2.5',
    'acompressor=threshold=0.063:ratio=4:attack=4:release=100:makeup=2.5',
    'afade=t=in:d=0.015',
    'areverse,afade=t=in:d=0.12,areverse',
].join(',')

const ffmpeg = (args) => {
    const run = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { maxBuffer: 1 << 28 })
    if (run.error) throw run.error
    if (run.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${run.stderr}`)
    return run
}

/** The recording's voiced stretches, in seconds (`whole`: one, from the first sound to the last). */
function phrases(file, whole) {
    const rate = 16000
    const pcm = ffmpeg(['-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-']).stdout
    const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
    const size = Math.round(rate * SPLIT.frame)
    const loud = []
    for (let i = 0; i + size <= samples.length; i += size) {
        let sum = 0
        for (let k = i; k < i + size; k++) sum += samples[k] ** 2
        loud.push(10 * Math.log10(sum / size + 1e-12) > SPLIT.voice)
    }
    const spans = []
    loud.forEach((on, i) => {
        if (!on) return
        const t = i * SPLIT.frame
        const last = spans.at(-1)
        if (last && t - last[1] < SPLIT.pause) last[1] = t + SPLIT.frame
        else spans.push([t, t + SPLIT.frame])
    })
    const length = samples.length / rate
    if (whole && spans.length) spans.splice(0, spans.length, [spans[0][0], spans.at(-1)[1]])
    return spans
        .filter(([from, to]) => to - from >= SPLIT.shortest)
        .map(([from, to]) => [Math.max(0, from - SPLIT.before), Math.min(length, to + SPLIT.after)])
}

const measure = (file, filter) => ffmpeg(['-i', file, '-af', filter, '-f', 'null', '-']).stderr.toString()
const rms = (file) => Number(measure(file, 'astats=measure_overall=RMS_level:measure_perchannel=none').match(/RMS level dB: (-?[\d.]+)/)[1])
// Padded: a clip shorter than the meter's 400 ms window still gets a reading
const lufs = (file) => Number(measure(file, 'apad=pad_dur=0.5,ebur128').match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)[1])

/** One phrase: cleaned up, then brought to the clips' loudness. */
function dress(file, [from, to], out, work) {
    const clean = join(work, 'clean.wav')
    ffmpeg(['-ss', from.toFixed(3), '-to', to.toFixed(3), '-i', file, '-af', VOICE, '-c:a', 'pcm_f32le', clean])
    const lift = 10 ** ((LOUDNESS - lufs(clean)) / 20)
    ffmpeg([
        '-i', clean,
        '-af', `volume=${lift.toFixed(4)},alimiter=limit=${(10 ** (CEILING / 20)).toFixed(4)}:attack=2:release=60:level=0`,
        // No tags carried over: a phone recording's date or place stays off the clip
        '-map_metadata', '-1', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k', out,
    ])
    return out
}

const args = process.argv.slice(2)
const whole = args.includes('--whole')
const [target, ...files] = args.filter((arg) => arg !== '--whole')
const [pack, moment] = (target ?? '').split('/')
if (!pack || !MOMENTS.includes(moment) || !files.length) {
    console.error(`Usage: node scripts/voice-lines.mjs [--whole] <pack>/<moment> <recording> [<recording> ...]\nMoments: ${MOMENTS.join(', ')}`)
    process.exit(1)
}
const folder = join(ROOT, pack, moment)
mkdirSync(folder, { recursive: true })
let next = Math.max(0, ...readdirSync(folder).map((name) => Number(name.match(new RegExp(`^${moment}-(\\d+)\\.`))?.[1] ?? 0))) + 1
const work = mkdtempSync(join(tmpdir(), 'voice-lines-'))
try {
    for (const recording of files.map((file) => resolve(file.replace(/^~(?=\/)/, process.env.HOME)))) {
        const spans = phrases(recording, whole)
        if (!spans.length) console.warn(`Nothing loud enough in ${recording}`)
        for (const span of spans) {
            const out = dress(recording, span, join(folder, `${moment}-${next++}.mp3`), work)
            console.log(`${recording.split('/').pop()} ${span[0].toFixed(2)}–${span[1].toFixed(2)} s → ${out}`)
        }
    }
} finally {
    rmSync(work, { recursive: true, force: true })
}
