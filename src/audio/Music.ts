// The soundtrack and its radio: each lap plays its station (data/music.ts; the files are in
// audio/music/), picked on the paddock's RADIO cards and remembered per lap: LOCAL (the lap's own
// song, the default), any one song on loop, ALL (the radio's songs, shuffled) or OFF. It streams
// through an <audio> element into the mix's master, so M mutes it with everything else. It starts
// from the top at the green light (on the proving grid, as you drive out), plays until the grid or
// the paddock, and dips under a voice reaction. Y seeks the next station, in card order from LOCAL.
// Red Mesa's LOCAL is its meme song in meme mode (N: the voice reactions on, in the meme pack); N
// mid-race swaps it in or out.

import type { Sfx } from '../combat/Sfx'
import { music as tuning, type Station } from '../data/music'

/** Each lap's station, by map id. */
const RADIO_KEY = 'rcng.radio'
/** Y's old setting: music off made every lap's station OFF. */
const LEGACY_KEY = 'rcng.music'
/** The songs by name (the file's, without the extension), found at build time. */
const songs = new Map(
    Object.entries(import.meta.glob<string>('./music/*.{mp3,ogg,m4a}', { query: '?url', import: 'default', eager: true })).map(([path, url]) => [
        path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, ''),
        new URL(url, location.href).href,
    ]),
)

/** A station's card on the paddock's RADIO step. */
export interface StationCard {
    station: Station
    name: string
    tagline: string
    /** Seconds (ALL: every song's), or null (OFF). */
    length: number | null
    /** Whose song it is (Mars), or Shuffle. */
    home: string
    /** Lit cells per column (0–8): 16 for the card, 26 for the sheet. */
    card: number[]
    sheet: number[]
}

/** A lap's pick, on the RADIO sheet. */
export interface LapPick {
    label: string
    pick: string
    here: boolean
}

export class Music {
    /** A song starts (the green light, a seek, ALL's next): the console's line, and a short one for the pod's. */
    onLine: (line: string, short: string) => void = () => {}
    private readonly element = new Audio()
    private gain: GainNode | null = null
    /** On the road with music wanted (since the green light): it plays unless the station is OFF. */
    private rolling = false
    /** The lap (a map id) whose station plays. */
    private lap: string | null = null
    private readonly picks: Record<string, Station>
    /** ALL's order (shuffled at each start) and where it's at. */
    private shuffle: string[] = []
    private at = 0
    /** The song loaded (a name in `songs`), and the gain that brings it to the reference loudness. */
    private song: string | null = null
    private trim = 1

    constructor(private readonly sfx: Sfx) {
        let picks: Record<string, Station> = {}
        try {
            picks = JSON.parse(localStorage.getItem(RADIO_KEY) ?? '{}')
        } catch {}
        if (!localStorage.getItem(RADIO_KEY) && localStorage.getItem(LEGACY_KEY) === 'off') for (const id in tuning.laps) picks[id] = 'off'
        this.picks = picks

        const element = this.element
        element.preload = 'auto'
        // ALL's song ended: the next one (update() loads it). A single song loops.
        element.addEventListener('ended', () => {
            if (this.station !== 'all' || !this.shuffle.length) return
            this.at = (this.at + 1) % this.shuffle.length
            this.announce()
        })
        // The first key or click: the element joins the mix (silent), and a play inside that gesture
        // lets the later ones (the green light, seconds on) start in browsers that want a gesture
        const unlock = () => {
            if (!this.connect()) return
            window.removeEventListener('keydown', unlock)
            window.removeEventListener('pointerdown', unlock)
            if (!this.rolling && element.src) element.play().then(() => void (this.rolling || element.pause()), () => {})
        }
        window.addEventListener('keydown', unlock)
        window.addEventListener('pointerdown', unlock)
    }

    /** The lap being raced: its station loads now, ready for the lights. */
    setLap(id: string): void {
        this.lap = id
        this.load()
    }

    /** The lap's station. A song that is the lap's own is LOCAL. */
    get station(): Station {
        const picked = (this.lap && this.picks[this.lap]) || 'local'
        return picked === this.local() || !this.known(picked) ? 'local' : picked
    }

    /** A station picked for this lap (a card, or Y). On the road, it plays from the top. */
    pick(station: Station): void {
        if (!this.lap) return
        this.picks[this.lap] = station === this.local() ? 'local' : station
        localStorage.setItem(RADIO_KEY, JSON.stringify(this.picks))
        if (this.station === 'all') this.reshuffle()
        if (this.station === 'off') this.song = null // back on, it starts from the top
        if (this.rolling) this.announce()
    }

    /** Y: the next station, LOCAL first, then the other songs in card order, ALL, OFF. */
    seek(): void {
        const order = this.order()
        this.pick(order[(order.indexOf(this.station) + 1) % order.length])
        if (!this.rolling) this.announce()
    }

    /** The green light: the station, from the top. */
    start(): void {
        this.rolling = true
        if (this.station === 'all') this.reshuffle()
        this.load()
        this.element.currentTime = 0
        if (this.station !== 'off') this.announce()
    }

    /** Back on the grid, or in the paddock: it fades out and pauses. */
    stop(): void {
        this.rolling = false
    }

    /** The RADIO step's cards: the songs (in meme mode, the lap's meme song after its own), ALL, OFF. */
    cards(): StationCard[] {
        const home = (song: string) => Object.values(tuning.laps).find((lap) => lap.track === song || lap.meme === song)
        const cards: StationCard[] = this.songList().map((id) => {
            const song = tuning.songs[id]
            const lap = home(id)
            const meme = lap?.meme === id
            return {
                station: id === this.local() ? 'local' : id,
                name: song.name,
                tagline: lap ? `${lap.label}'s ${meme ? 'meme' : 'own'} song.` : 'A song on loop.',
                length: song.length,
                home: meme ? 'Meme' : (lap?.label ?? ''),
                card: song.card,
                sheet: song.sheet,
            }
        })
        const all = tuning.radio.reduce((sum, id) => sum + tuning.songs[id].length, 0)
        cards.push({ station: 'all', name: 'All', tagline: 'Every song, shuffled.', length: all, home: 'Shuffle', card: tuning.all.card, sheet: tuning.all.sheet })
        cards.push({ station: 'off', name: 'Off', tagline: 'The cars and the fight, no music.', length: null, home: '', card: new Array(16).fill(0), sheet: new Array(26).fill(0) })
        return cards
    }

    /** Every lap's pick, for the RADIO sheet: this one's lit. */
    lapPicks(): LapPick[] {
        return Object.entries(tuning.laps).map(([id, lap]) => {
            const picked = this.picks[id] ?? 'local'
            const song = picked === 'local' ? (this.sfx.meme && lap.meme) || lap.track : picked
            return { label: lap.label, pick: picked === 'all' ? 'All' : picked === 'off' ? 'Off' : (tuning.songs[song]?.name ?? ''), here: id === this.lap }
        })
    }

    /** The lap whose station it is (the proving grid plays Red Mesa's). */
    get lapLabel(): string {
        return (this.lap && tuning.laps[this.lap]?.label) || ''
    }

    /** The dock's value: LOCAL, a song's short name, ALL or OFF. */
    get short(): string {
        const station = this.station
        return station === 'local' || station === 'all' || station === 'off' ? station : (tuning.songs[station]?.short ?? station)
    }

    /** Once a frame: the level follows (in, out, under a voice), and a song faded out pauses. */
    update(): void {
        const element = this.element
        const gain = this.gain
        if (!gain) return
        // A new song (a pick, ALL's next, meme mode turned on or off mid-race): from the top, faded in
        if (this.load() && this.rolling) {
            gain.gain.cancelScheduledValues(gain.context.currentTime)
            gain.gain.setValueAtTime(0, gain.context.currentTime)
            element.currentTime = 0
        }
        const playing = this.rolling && this.station !== 'off' && this.song !== null
        const talking = this.sfx.talking
        const target = playing ? tuning.level * this.trim * (talking ? tuning.duck : 1) : 0
        gain.gain.setTargetAtTime(target, gain.context.currentTime, playing && talking ? tuning.duckTime : tuning.fade)
        if (playing && element.paused) element.play().catch(() => {})
        if (!playing && !element.paused && gain.gain.value < 0.003) element.pause()
    }

    /** The lap's own song now (meme mode can change it). */
    private local(): string | null {
        const lap = this.lap ? tuning.laps[this.lap] : undefined
        return lap ? (this.sfx.meme && lap.meme) || lap.track : null
    }

    /** The songs on cards: the radio's, and in meme mode this lap's meme song after its own. */
    private songList(): string[] {
        const lap = this.lap ? tuning.laps[this.lap] : undefined
        const list = [...tuning.radio]
        if (this.sfx.meme && lap?.meme) list.splice(list.indexOf(lap.track) + 1, 0, lap.meme)
        return list.filter((id) => songs.has(id))
    }

    /** Y's order: LOCAL, the other songs in card order, ALL, OFF. */
    private order(): Station[] {
        const local = this.local()
        return ['local', ...this.songList().filter((id) => id !== local), 'all', 'off']
    }

    private known(station: Station): boolean {
        return station === 'local' || station === 'all' || station === 'off' || songs.has(station)
    }

    private reshuffle(): void {
        const list = tuning.radio.filter((id) => songs.has(id))
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            ;[list[i], list[j]] = [list[j], list[i]]
        }
        this.shuffle = list
        this.at = 0
    }

    /** The song the station plays now. */
    private wanted(): string | null {
        const station = this.station
        if (station === 'off') return null
        if (station === 'local') return this.local()
        if (station === 'all') {
            if (!this.shuffle.length) this.reshuffle()
            return this.shuffle[this.at] ?? null
        }
        return station
    }

    /** The station's song, loaded. True when it's a different one. */
    private load(): boolean {
        this.element.loop = this.station !== 'all'
        const name = this.wanted()
        const url = name ? songs.get(name) : undefined
        if (!name || !url || name === this.song) return false
        this.song = name
        this.trim = 10 ** ((tuning.reference - (tuning.songs[name]?.loudness ?? tuning.reference)) / 20)
        this.element.src = url
        return true
    }

    /** The song's name on the console's line (ALL says so), or RADIO OFF. */
    private announce(): void {
        const station = this.station
        if (station === 'off') return this.onLine('RADIO OFF', 'RADIO OFF')
        const song = this.wanted()
        const info = song ? tuning.songs[song] : undefined
        if (!info) return
        if (station === 'all') this.onLine(`ALL · ${info.name}`, `ALL · ${info.short}`)
        else this.onLine(info.name, info.name)
    }

    /** Into the mix, once the audio runs (the first key or click). */
    private connect(): boolean {
        if (this.gain) return true
        const bus = this.sfx.bus
        if (!bus) return false
        this.gain = bus.context.createGain()
        this.gain.gain.value = 0
        bus.context.createMediaElementSource(this.element).connect(this.gain).connect(bus.master)
        return true
    }
}
