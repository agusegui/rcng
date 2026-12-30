// Drift: brake while steering and the tail lets go; hold the throttle to keep it out; the car
// catches itself. No mode, no button of its own, no score (VehiclePhysics).
//
// Rapier's tyres (folio's, unchanged) keep their full grip past the limit, so a slide never
// feeds itself, and a locked rear only brakes: the car could not drift. Four things change that:
// - Breakaway. Past `peak` degrees of slip the rear tyres let go, down to `kinetic` of their grip
//   at `full`. Ordinary cornering never gets there (the fronts run out first: folio's car pushes
//   wide), so grip driving is unchanged.
// - The handbrake. The brake held while steering past `steer`, above `minSpeed`: the fronts roll,
//   and the rears drag lightly and keep `handbrake` of their grip (side stiffness too).
// - Self-steer. In a slide the front wheels turn toward the way the car is going, as caster turns
//   a real car's, by `selfSteer` × the body's slip, up to `lock` × the steering's reach. This is
//   what makes it catchable on keys: without it every flick spins.
// - The catch. The faster the flick, the more it spins: past a point the front wheels can't hold it.
//   A slide that keeps opening has its spin damped, so it settles at an angle instead.
// The drive modes decide what the throttle does in a slide. In 2H the rear-driven cars (Buggy,
// Safari, Wedge, Trail) lose up to `power` more rear grip at full throttle, so the throttle holds
// the slide and lifting tightens it. In 4L the throttle doesn't help and the limiter keeps the car
// slow: a flick barely turns it.
// The front-drive Hatch and Ridge hold a slide on the steering instead.
//
// Sliding is the quick way round a hairpin, not round a sweeper. From 65 km/h on dirt, a flick
// pivots the car within a few metres where grip needs 27 m and 2.3 s, but it nearly stops doing it.

export const drift = {
    /** Rear slip angle (degrees) where the tyres' grip peaks, and where it has fallen to `kinetic`. */
    peak: 6,
    full: 20,
    /** Rear grip left in a full slide. */
    kinetic: 0.7,
    /** In 2H on a rear-driven car, full throttle takes this much more rear grip in a slide. */
    power: 0.25,
    /** Rear grip and side stiffness left while the handbrake is on. */
    handbrake: 0.5,
    /** The handbrake: the brake held with the steering past this, above this speed (sim units, ≈ 18 km/h). */
    steer: 0.5,
    minSpeed: 2.5,
    /** Front wheels turned toward travel per radian of body slip, up to this × the steering's reach. */
    selfSteer: 1,
    lock: 1.4,
    /**
     * The catch: a slide still opening past `from` degrees of body slip (read `lead` s ahead) has
     * its spin damped, by up to `rate` a second at `to`. It never pulls the tail back, only stops
     * it coming round, so a flick at 120 km/h is a slide, as it is at 65, not a spin to a stop.
     */
    catch: { from: 30, to: 60, lead: 0.1, rate: 14 },
}
