/** The menus are drawn on a 960 × 540 screen: 1×, 1.25×, 1.5× … up to 2× on bigger windows. */
export const BOARD = { width: 960, height: 540 }

export function boardScale(): number {
    const fit = Math.min(window.innerWidth / BOARD.width, window.innerHeight / BOARD.height)
    return Math.max(1, Math.min(2, Math.floor(fit * 4) / 4))
}
