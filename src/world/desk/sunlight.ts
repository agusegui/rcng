// The sun as it comes through the studio's window: big soft panes of light across the desks, the bars
// between them blurred by the metres they've come, and a car going bright and dim as it drives through.
// It is the light's own colour that changes with the place, so everything it falls on agrees.

import * as THREE from 'three/webgpu'

const { Fn, positionWorld, uniform, vec2, float, mix, smoothstep, abs, fract, sin, cos } = THREE.TSL

/** A pane's width and height as they fall on the desk (m), the bar between two, and how soft its edge is. */
const PANE = vec2(58, 74)
const BAR = 5
const SOFT = 5.5
/** How the panes lie across the desk (radians from above). */
const TURN = -0.33
/** What's left of the light in the bars' shade: what comes round them from the rest of the sky. */
const SHADE = 0.34

export function throughWindow(sun: THREE.DirectionalLight): void {
    const light = uniform(new THREE.Color()).onRenderUpdate((_: unknown, self: { value: THREE.Color }) => void self.value.copy(sun.color).multiplyScalar(sun.intensity))
    const ray = uniform(new THREE.Vector3()).onRenderUpdate((_: unknown, self: { value: THREE.Vector3 }) => void self.value.copy(sun.position).sub(sun.target.position).normalize())
    const pane = Fn(() => {
        // Where this light would have met the desktop
        const at = positionWorld.xz.sub(ray.xz.mul(positionWorld.y.div(ray.y.max(0.2))))
        const turned = vec2(at.x.mul(cos(float(TURN))).sub(at.y.mul(sin(float(TURN)))), at.x.mul(sin(float(TURN))).add(at.y.mul(cos(float(TURN)))))
        const across = abs(fract(turned.div(PANE)).sub(0.5)).mul(PANE)
        const inside = vec2(PANE).mul(0.5).sub(across)
        const open = smoothstep(BAR - SOFT, BAR + SOFT, inside)
        return mix(float(SHADE), float(1), open.x.mul(open.y))
    })()
    ;(sun as unknown as { colorNode: unknown }).colorNode = light.rgb.mul(pane)
}
