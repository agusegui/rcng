// The curtain a lap switch drops: the screen goes dark with the lap's name while the page reloads
// into that world's paddock, and lifts once the new scene has drawn. index.html darkens the page
// itself before any script runs, so there's no light frame in between.

import './curtain.css'

const FADE_MS = 240

export class Curtain {
    private readonly root: HTMLElement

    /** `closed`: already down (the page that comes back after a switch). */
    constructor(name: string, closed: boolean) {
        const root = document.createElement('div')
        root.className = `curtain${closed ? ' is-closed' : ''}`
        root.setAttribute('role', 'status')
        const label = document.createElement('span')
        label.textContent = name
        root.appendChild(label)
        document.body.appendChild(root)
        this.root = root
    }

    /** Drop it: resolves once the screen is dark. */
    close(): Promise<void> {
        void this.root.offsetWidth // start from open, so it fades
        this.root.classList.add('is-closed')
        return new Promise((resolve) => setTimeout(resolve, FADE_MS + 20))
    }

    /** Lift it, then take it away (the page's own background goes back to normal under it). */
    lift(): void {
        document.documentElement.style.removeProperty('background')
        this.root.classList.remove('is-closed')
        setTimeout(() => this.root.remove(), FADE_MS + 20)
    }
}
