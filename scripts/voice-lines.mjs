// Recordings → voice clips (data/reactions.ts), written to
// src/audio/voice/<pack>/<group>/<moment>/<voice>-<n>.mp3. Two ways in:
//
// Voice notes: each recording split at its pauses, every phrase one more clip for the moment,
// numbered on from the clips already there, cleaned up: rumble and hiss off, the room's hum taken
// out, a little boxiness cut, a little presence, compressed, then every clip brought to one
// loudness under a limiter. --whole keeps each recording as one clip (a noise with gaps in it),
// only trimmed. The voice is `notes` unless named.
//
//   FFMPEG=/opt/homebrew/bin/ffmpeg node scripts/voice-lines.mjs meme/great-shot ~/Downloads/voice-note.m4a
//
// A sheet: studio takes of a voice (already clean), cut where the sheet says, one line a clip.
// Each recording keeps its own dynamics (one gain for all its lines brings it to the loudness), so
// a shout stays louder than a word. The sheet's clips replace that voice's in the moments it names.
//
//   FFMPEG=/opt/homebrew/bin/ffmpeg node scripts/voice-lines.mjs --sheet art/voices/sheet.json
//
//   { "pack": "official",
//     "recordings": [{ "voice": "rock", "file": "raw/rock.mp3",        (paths from the sheet's folder)
//                      "lines": [{ "moment": "three", "from": 0.02, "to": 0.79, "says": "Three" },
//                                { "moment": "ready", "take": 2, ... }] }] }   (take: its number, else the next)
//
// Dry: the space around a clip (a room, sometimes an echo) is the game's, new on every play. No
// tags carried over (a phone recording's date or place, an account name). Needs ffmpeg on the
// PATH, or named in FFMPEG (an Intel build won't launch from an arm64 Node: point it at the
// native one), and a Node that runs TypeScript (23.6 on) for the moments' list.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { moments } from '../src/data/reactions.ts'

const ROOT = resolve(import.meta.dirname, '../src/audio/voice')

/** Phrase finding: 20 ms frames louder than `voice` dB RMS, pauses shorter than `pause` s bridged. */
const SPLIT = { frame: 0.02, voice: -35, pause: 0.35, shortest: 0.3, before: 0.06, after: 0.18 }
/** Loudness every clip (a note) or recording (a sheet's) is brought to (LUFS), and the limiter's ceiling (dBFS). */
const LOUDNESS = -14
const CEILING = -1

/** A phone's voice note: cleaned up and evened out. */
const NOTE = [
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
/** A studio take, already clean: only the rumble off, and the cut's edges softened. */
const TAKE = ['aformat=sample_fmts=fltp:channel_layouts=mono', 'highpass=f=60:poles=2', 'afade=t=in:d=0.008', 'areverse,afade=t=in:d=0.03,areverse'].join(',')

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
// Padded: a clip shorter than the meter's 400 ms window still gets a reading
const lufs = (file) => Number(measure(file, 'apad=pad_dur=0.5,ebur128').match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)[1])

/**
 * One stretch of a recording through `chain`, limited and encoded: a note brought to the loudness
 * by itself (`lift` null), a sheet's line lifted with its recording (`lift` dB).
 */
function dress(file, [from, to], chain, lift, out, work) {
    const clean = join(work, 'clean.wav')
    ffmpeg(['-ss', from.toFixed(3), '-to', to.toFixed(3), '-i', file, '-af', chain, '-c:a', 'pcm_f32le', clean])
    const gain = 10 ** ((lift ?? LOUDNESS - lufs(clean)) / 20)
    ffmpeg([
        '-i', clean,
        '-af', `volume=${gain.toFixed(4)},alimiter=limit=${(10 ** (CEILING / 20)).toFixed(4)}:attack=2:release=60:level=0`,
        ...(lift === null ? ['-ar', '48000', '-b:a', '192k'] : ['-b:a', '128k']),
        '-map_metadata', '-1', '-c:a', 'libmp3lame', out,
    ])
    return out
}

/** A moment's folder, <pack>/<group>/<moment>, made if it's new. */
function folderOf(pack, moment) {
    if (!moments[moment]) throw new Error(`No moment "${moment}". Moments: ${Object.keys(moments).join(', ')}`)
    const folder = join(ROOT, pack, moments[moment].group, moment)
    mkdirSync(folder, { recursive: true })
    return folder
}
/** A voice's clips in a folder. */
const clipsOf = (folder, voice) => readdirSync(folder).filter((name) => new RegExp(`^${voice}-\\d+\\.\\w+$`).test(name))

function notes(args) {
    const whole = args.includes('--whole')
    const [target, ...files] = args.filter((arg) => arg !== '--whole')
    const [pack, moment, voice = 'notes'] = (target ?? '').split('/')
    if (!pack || !moment || !files.length) {
        console.error(`Usage: node scripts/voice-lines.mjs [--whole] <pack>/<moment>[/<voice>] <recording> [<recording> ...]\n       node scripts/voice-lines.mjs --sheet <sheet.json>\nMoments: ${Object.keys(moments).join(', ')}`)
        process.exit(1)
    }
    const folder = folderOf(pack, moment)
    let next = Math.max(0, ...clipsOf(folder, voice).map((name) => Number(name.match(/-(\d+)\.\w+$/)[1]))) + 1
    const work = mkdtempSync(join(tmpdir(), 'voice-lines-'))
    try {
        for (const recording of files.map((file) => resolve(file.replace(/^~(?=\/)/, process.env.HOME)))) {
            const spans = phrases(recording, whole)
            if (!spans.length) console.warn(`Nothing loud enough in ${recording}`)
            for (const span of spans) {
                const out = dress(recording, span, NOTE, null, join(folder, `${voice}-${next++}.mp3`), work)
                console.log(`${recording.split('/').pop()} ${span[0].toFixed(2)}–${span[1].toFixed(2)} s → ${out}`)
            }
        }
    } finally {
        rmSync(work, { recursive: true, force: true })
    }
}

function sheet(path) {
    const at = resolve(path)
    const { pack, recordings } = JSON.parse(readFileSync(at, 'utf8'))
    // The sheet's voices start over in every moment it names
    for (const { voice, lines } of recordings) {
        for (const moment of new Set(lines.map((line) => line.moment))) {
            const folder = folderOf(pack, moment)
            for (const name of clipsOf(folder, voice)) rmSync(join(folder, name))
        }
    }
    const work = mkdtempSync(join(tmpdir(), 'voice-lines-'))
    try {
        for (const { voice, file, lines } of recordings) {
            const recording = resolve(dirname(at), file)
            const lift = LOUDNESS - lufs(recording)
            console.log(`${voice}: ${file}, ${lift >= 0 ? '+' : ''}${lift.toFixed(1)} dB to ${LOUDNESS} LUFS`)
            const count = new Map()
            for (const { moment, from, to, take, says } of lines) {
                const n = take ?? (count.get(moment) ?? 0) + 1
                count.set(moment, n)
                const out = dress(recording, [from, to], TAKE, lift, join(folderOf(pack, moment), `${voice}-${n}.mp3`), work)
                console.log(`  ${from.toFixed(2)}–${to.toFixed(2)} s  ${moment}/${voice}-${n}  ${lufs(out).toFixed(1)} LUFS  "${says ?? ''}"`)
            }
        }
    } finally {
        rmSync(work, { recursive: true, force: true })
    }
}

const args = process.argv.slice(2)
if (args[0] === '--sheet' && args[1]) sheet(args[1])
else notes(args)
