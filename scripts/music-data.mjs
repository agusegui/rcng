// Measures the soundtrack for data/music.ts: each song's length, its integrated loudness (the mix
// plays every song as loud as the reference) and its shape, the loudness over the song as cell
// columns of 8 that the radio draws on its cards (16 columns) and its sheet (26). ALL's shape is
// the radio's songs back to back.
//
// ffmpeg on the PATH, or named in FFMPEG (an Intel build won't launch from an arm64 Node):
//   FFMPEG=/opt/homebrew/bin/ffmpeg node scripts/music-data.mjs
// It prints the `songs` and `all` entries to paste into data/music.ts.

import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '../src/audio/music')
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
/** The decode rate for shapes: plenty for a loudness envelope. */
const RATE = 4000
/** One cell is this many dB: the loudest column fills 8 cells. */
const DB_PER_CELL = 1.5

function run(args) {
    const result = spawnSync(ffmpeg, ['-hide_banner', '-nostats', ...args], { maxBuffer: 1 << 30 })
    if (result.status !== 0) throw new Error(result.stderr.toString())
    return result
}

/** The song as mono float samples at RATE. */
function samples(file) {
    const raw = run(['-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']).stdout
    return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
}

function loudness(file) {
    const log = run(['-i', file, '-af', 'ebur128', '-f', 'null', '-']).stderr.toString()
    return Number(log.match(/I:\s+(-?[\d.]+) LUFS/g).pop().match(/-?[\d.]+/)[0])
}

/** Columns of lit cells (1..8): each column's RMS level against the loudest. */
function shape(data, columns) {
    const step = Math.floor(data.length / columns)
    const db = []
    for (let c = 0; c < columns; c++) {
        let sum = 0
        for (let i = c * step; i < (c + 1) * step; i++) sum += data[i] * data[i]
        db.push(20 * Math.log10(Math.max(Math.sqrt(sum / step), 1e-6)))
    }
    const top = Math.max(...db)
    return db.map((value) => Math.max(1, Math.min(8, Math.round(8 + (value - top) / DB_PER_CELL))))
}

const files = readdirSync(dir).filter((name) => /\.(mp3|ogg|m4a)$/.test(name)).sort()
const all = []
console.log('songs: {')
for (const name of files) {
    const id = name.replace(/\.\w+$/, '')
    const data = samples(join(dir, name))
    if (!id.startsWith('la-concha')) all.push(data) // ALL plays the radio's songs, not the meme song
    const length = Math.round((data.length / RATE) * 10) / 10
    console.log(`    '${id}': { length: ${length}, loudness: ${loudness(join(dir, name))}, card: [${shape(data, 16)}], sheet: [${shape(data, 26)}] },`)
}
console.log('},')
const joined = new Float32Array(all.reduce((sum, data) => sum + data.length, 0))
all.reduce((at, data) => (joined.set(data, at), at + data.length), 0)
console.log(`all: { card: [${shape(joined, 16)}], sheet: [${shape(joined, 26)}] },`)
