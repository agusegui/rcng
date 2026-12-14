// The spaces sounds sit in, as convolution reverbs' impulse responses made here rather than
// loaded: the engines' hall, and the voices' room.

/**
 * The hall: two seconds of decorrelated noise per side, dying away (about 2 s to silence), kept
 * between 90 and 900 Hz so the hum's lowest notes don't pile up in it. It starts 18 ms late.
 */
export function hall(context: BaseAudioContext): AudioBuffer {
    const rate = context.sampleRate
    const length = Math.round(rate * 2)
    const buffer = context.createBuffer(2, length, rate)
    const delay = Math.round(rate * 0.018)
    const low = 1 - Math.exp((-2 * Math.PI * 900) / rate)
    const high = 1 - Math.exp((-2 * Math.PI * 90) / rate)
    let seed = 0x9e3779b9
    for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel)
        let smooth = 0
        let floor = 0
        for (let i = delay; i < length; i++) {
            seed ^= seed << 13
            seed ^= seed >>> 17
            seed ^= seed << 5
            smooth += ((seed >>> 0) / 2147483648 - 1 - smooth) * low
            floor += (smooth - floor) * high
            data[i] = (smooth - floor) * Math.exp(-(i - delay) / rate / 0.3)
        }
    }
    return buffer
}

/**
 * The voices' room: walls a few metres off rather than a hall. Six early reflections in the first
 * 60 ms, each a step quieter, on a short diffuse tail (about half a second to silence) kept between
 * 150 Hz and 5 kHz.
 */
export function room(context: BaseAudioContext): AudioBuffer {
    const rate = context.sampleRate
    const length = Math.round(rate * 0.6)
    const buffer = context.createBuffer(2, length, rate)
    const tail = Math.round(rate * 0.012)
    const low = 1 - Math.exp((-2 * Math.PI * 5000) / rate)
    const high = 1 - Math.exp((-2 * Math.PI * 150) / rate)
    let seed = 0x2545f491
    const random = () => {
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        return (seed >>> 0) / 4294967296
    }
    for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel)
        for (let k = 0; k < 6; k++) {
            const at = Math.round(rate * (0.008 + 0.009 * k + random() * 0.006))
            data[at] += (random() < 0.5 ? -0.5 : 0.5) * 0.75 ** k
        }
        let smooth = 0
        let floor = 0
        for (let i = tail; i < length; i++) {
            smooth += (random() * 2 - 1 - smooth) * low
            floor += (smooth - floor) * high
            data[i] += (smooth - floor) * 0.6 * Math.exp(-(i - tail) / rate / 0.12)
        }
    }
    return buffer
}
