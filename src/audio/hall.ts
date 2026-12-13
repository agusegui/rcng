// The hall the engines and the kill callouts sit in: a convolution reverb's impulse response,
// made here rather than loaded.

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
