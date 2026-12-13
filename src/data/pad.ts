// The game pad: any controller the browser maps to the standard layout. In Chrome, Edge and
// Safari that's the DualSense, the DualShock 4, Xbox pads and most Bluetooth pads. Firefox leaves
// some of them unmapped (the pod says so). The buttons are bound in core/Inputs, and rumble is in
// core/Rumble.

export const pad = {
    /**
     * The left stick's steering. The deadzone is cut out and the rest is rescaled to 0..1, then
     * raised to `curve`, so small corrections stay small and full deflection is still full lock.
     */
    steer: { deadzone: 0.12, curve: 1.35 },
    /**
     * The right stick orbits the camera, in rad/s at full deflection. Once it's released, the
     * view eases back after `hold` seconds.
     */
    look: { deadzone: 0.2, yaw: 2.6, pitch: 1.3, hold: 0.8 },
    /**
     * The left stick steps the paddock's menus. Past `on` it steps once. Held there, it repeats
     * after `delay` seconds, then every `every` seconds. Back under `off`, it re-arms.
     */
    nav: { on: 0.6, off: 0.35, delay: 0.45, every: 0.16 },
    /**
     * Rumble. Knocks add to two levels that settle at `decay` per second: the heavy motor
     * (blasts, landings) and the light one (shots, scrapes). The pad follows them in pulses
     * `pulse` seconds long, re-sent every `resend` seconds while they're above `floor`. `scale`
     * is the overall strength.
     */
    rumble: { scale: 1, decay: { strong: 6, weak: 10 }, floor: 0.03, pulse: 0.12, resend: 0.05 },
}
