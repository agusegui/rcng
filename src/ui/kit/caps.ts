// A control's cap, as HTML: a key cap for the keyboard, a round one for a pad's button. The
// PlayStation's four symbols, the d-pad's arms and a stick are drawn (8 × 8, in the cap's ink).

import type { Device } from '../../core/Inputs'

const dpad = (arm: string) => `<path d="M2.7 0H5.3V2.7H8V5.3H5.3V8H2.7V5.3H0V2.7H2.7Z" fill="currentColor" opacity="0.28" stroke="none"/><path d="${arm}" fill="currentColor" stroke="none"/>`

const symbols: Record<string, [label: string, svg: string]> = {
    '✕': ['Cross', '<path d="M1.5 1.5L6.5 6.5M6.5 1.5L1.5 6.5"/>'],
    '○': ['Circle', '<circle cx="4" cy="4" r="2.9"/>'],
    '□': ['Square', '<rect x="1.25" y="1.25" width="5.5" height="5.5"/>'],
    '△': ['Triangle', '<path d="M4 1.1L7 6.4H1Z"/>'],
    'd-up': ['D-pad up', dpad('M2.7 0H5.3V3.4L4 4.7L2.7 3.4Z')],
    'd-down': ['D-pad down', dpad('M2.7 8H5.3V4.6L4 3.3L2.7 4.6Z')],
    stick: ['Stick', '<circle cx="4" cy="4" r="3.3" stroke-width="0.8"/><circle cx="4" cy="4" r="1.7" fill="currentColor" stroke="none"/>'],
}

export function capHtml(glyph: string, device: Device): string {
    const symbol = device === 'keys' ? undefined : symbols[glyph]
    if (symbol) return `<kbd class="cap is-face" aria-label="${symbol[0]}"><svg viewBox="0 0 8 8" width="8" height="8" aria-hidden="true">${symbol[1]}</svg></kbd>`
    return `<kbd class="cap${device === 'keys' ? '' : glyph.length > 1 ? ' is-wide' : ' is-face'}">${glyph}</kbd>`
}
