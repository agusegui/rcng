// Quality: how much each frame costs the GPU, picked in the paddock (the QUALITY dock) or by Auto.
// Every tier draws the same world: the trails, mounds and islands are the lap, so they stay. The
// tiers differ only in what the GPU spends on it:
//
//   LOW     about 1 MP drawn, no glow, no focus blur, headlights without light (lenses and beams
//           stay), 1024 shadow map, half the dust
//   MEDIUM  about 2 MP (1080p), glow, only your own headlights light the road, ¾ of the dust
//   HIGH    the screen's own pixels (up to 2×), focus blur in the isometric view and the paddock,
//           every car's headlights
//   ULTRA   HIGH with contact shadows (GTAO) and a 4096 shadow map: where heavier work lands first
//   AUTO    starts where it last settled (HIGH the first time) and steps down a tier when most
//           frames take over 27 ms (30 fps or less) for 4 s running. It never steps up by itself:
//           picking AUTO again starts it over from HIGH
//
// The pick is remembered (rcng.quality, and Auto's tier in rcng.quality.auto); ?quality=low (…)
// picks one for a visit without saving it.

export type QualityId = 'low' | 'medium' | 'high' | 'ultra'
export type QualityMode = QualityId | 'auto'

export interface QualityTier {
    id: QualityId
    name: string
    tagline: string
    /** The most pixels drawn a frame (millions); null: the screen's own, up to 2× on HiDPI. */
    pixels: number | null
    bloom: boolean
    /** Focus blur (tilt-shift), where the view wants it. */
    tilt: boolean
    /** Contact shadows (GTAO). */
    ao: boolean
    /** Whose headlights light the world: every car's, the player's own, or none (lenses and beams stay). */
    lamps: 'all' | 'player' | 'none'
    shadowMap: number
    /** Dust puffs thrown, as a share of the full count (the haze they leave is the same). */
    dust: number
    /**
     * GPU ms per megapixel drawn, at night with four cars on the grid (the development Mac, frame
     * times at 34 MP, the race paused): the cards' meters, scaled by the pixels each tier draws.
     */
    cost: number
}

export const tiers: Record<QualityId, QualityTier> = {
    low: {
        id: 'low',
        name: 'Low',
        tagline: 'Fewer pixels and no glow. For older laptops.',
        pixels: 1,
        bloom: false,
        tilt: false,
        ao: false,
        lamps: 'none',
        shadowMap: 1024,
        dust: 0.5,
        cost: 0.96,
    },
    medium: {
        id: 'medium',
        name: 'Medium',
        tagline: 'Full HD with glow. Your own lamps light the road.',
        pixels: 2.1,
        bloom: true,
        tilt: false,
        ao: false,
        lamps: 'player',
        shadowMap: 2048,
        dust: 0.75,
        cost: 1.11,
    },
    high: {
        id: 'high',
        name: 'High',
        tagline: 'The whole look, at the screen’s own sharpness.',
        pixels: null,
        bloom: true,
        tilt: true,
        ao: false,
        lamps: 'all',
        shadowMap: 2048,
        dust: 1,
        cost: 1.45,
    },
    ultra: {
        id: 'ultra',
        name: 'Ultra',
        tagline: 'Adds contact shadows and finer sun shadows. Strong GPUs.',
        pixels: null,
        bloom: true,
        tilt: true,
        ao: true,
        lamps: 'all',
        shadowMap: 4096,
        dust: 1,
        cost: 2.7, // all of it over High is the contact shadows: the 4K sun shadow is free here
    },
}

export const tierOrder: QualityId[] = ['low', 'medium', 'high', 'ultra']
/** The paddock's cards, in order. */
export const modeOrder: QualityMode[] = ['auto', ...tierOrder]

const MODE_KEY = 'rcng.quality'
const AUTO_KEY = 'rcng.quality.auto'
/** Auto's first tier, and the most it picks: Ultra is only ever a choice. */
const AUTO_TOP: QualityId = 'high'

function stored(key: string): string | null {
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}
function store(key: string, value: string): void {
    try {
        localStorage.setItem(key, value)
    } catch {
        // private mode: just not remembered
    }
}
const isMode = (value: string | null): value is QualityMode => !!value && (value === 'auto' || value in tiers)
const isTier = (value: string | null): value is QualityId => !!value && value in tiers

const param = new URLSearchParams(location.search).get('quality')
const startMode: QualityMode = isMode(param) ? param : isMode(stored(MODE_KEY)) ? (stored(MODE_KEY) as QualityMode) : 'auto'
const autoTier = (): QualityId => {
    const tier = stored(AUTO_KEY)
    return isTier(tier) && tierOrder.indexOf(tier) <= tierOrder.indexOf(AUTO_TOP) ? tier : AUTO_TOP
}

/** What's picked (`mode`) and what's drawn (`tier`: Auto's current one, or the pick). Read anywhere. */
export const quality: { mode: QualityMode; tier: QualityTier } = {
    mode: startMode,
    tier: tiers[startMode === 'auto' ? autoTier() : startMode],
}

/**
 * Pick a mode (the paddock): remembered unless the address picked one for this visit. Picking
 * Auto starts it over from the top. Returns the tier now drawn.
 */
export function pickQuality(mode: QualityMode): QualityTier {
    quality.mode = mode
    if (mode === 'auto') store(AUTO_KEY, AUTO_TOP)
    quality.tier = tiers[mode === 'auto' ? AUTO_TOP : mode]
    if (!isMode(param)) store(MODE_KEY, mode)
    return quality.tier
}

/** The widest texture every GPU takes (WebGPU's default limit): a wider canvas draws nothing. */
const MAX_SIDE = 8192

/**
 * The pixel ratio for a canvas `width` × `height` CSS px: the screen's own, up to 2×, within the
 * tier's budget and never wider or taller than the GPU's textures go.
 */
export function pixelRatio(tier: QualityTier, width: number, height: number): number {
    const fits = MAX_SIDE / Math.max(1, width, height)
    const screen = Math.min(window.devicePixelRatio, 2, fits)
    if (!tier.pixels) return screen
    const budget = Math.sqrt((tier.pixels * 1e6) / Math.max(1, width * height))
    return Math.min(fits, Math.max(0.5, Math.min(screen, budget)))
}

/** Pixels a tier draws on this screen (millions), for the cards' meters. */
export function tierPixels(tier: QualityTier): number {
    const width = window.innerWidth
    const height = window.innerHeight
    const ratio = pixelRatio(tier, width, height)
    return (width * ratio * height * ratio) / 1e6
}

/** A frame this long or longer is a slow one (on a 60 Hz or 120 Hz screen: 30 fps or less). */
const SLOW_MS = 27
/** Frames are judged in windows this long; two slow ones in a row step down. */
const WINDOW_MS = 2000

/**
 * Auto: watches the frame rate and steps down a tier when it stays low. Frames are timed from one
 * call to the next (the renderer's loop). A window whose median frame is slow counts against the
 * tier, a fast one clears the count: one hitch (a shader compiling) never moves the median, a
 * machine drawing 3 frames a second still does. After any change it waits before judging.
 */
export class AutoQuality {
    /** Frames a second, smoothed (whatever the mode): the paddock's sheet shows it. */
    fps = 60
    private readonly frames: number[] = []
    private last = 0
    private span = 0
    private slow = 0
    private quietUntil = 0

    constructor(private readonly onStep: (tier: QualityTier) => void) {}

    /** Give the next few seconds a pass (a tier change, a lap loading, the tent opening). */
    settle(ms = 3000): void {
        this.quietUntil = Math.max(this.quietUntil, performance.now() + ms)
        this.frames.length = 0
        this.span = 0
        this.slow = 0
    }

    /** Once a frame. */
    frame(now: number): void {
        const dt = now - this.last
        this.last = now
        // Over 2 s: the tab was away, or a breakpoint; not a frame
        if (dt <= 0 || dt > 2000) return
        this.fps += (1000 / dt - this.fps) * Math.min(1, dt / 300)
        if (quality.mode !== 'auto' || document.hidden || now < this.quietUntil) return
        this.frames.push(dt)
        this.span += dt
        if (this.span < WINDOW_MS || this.frames.length < 4) return
        const sorted = this.frames.slice().sort((a, b) => a - b)
        const median = sorted[sorted.length >> 1]
        this.frames.length = 0
        this.span = 0
        this.slow = median > SLOW_MS ? this.slow + 1 : 0
        const at = tierOrder.indexOf(quality.tier.id)
        if (this.slow >= 2 && at > 0) {
            quality.tier = tiers[tierOrder[at - 1]]
            store(AUTO_KEY, quality.tier.id)
            this.settle()
            this.onStep(quality.tier)
        }
    }
}
