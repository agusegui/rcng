// Drives the moving suspension parts exported with the body (art/rig/build_rig.py).
//
// Every rig part is a pivot node (glTF extras: rig, corner, len) whose local +Y points
// along the member at rest. Each frame we re-aim members at their moving targets:
//   q = fromUnitVectors(restDir, newDir) · restQuaternion
// which keeps the authored roll (A-arms stay flat, hinging about the chassis X axis).
// Stretchy members (spring, CV axle, tie rod) also scale along local +Y.
//
// Kinematics are parallel, equal-length wishbones: the knuckle stays upright and moves
// on the arc of the arms, so the wheel tucks in slightly at full droop or bump, like
// a real double wishbone.

import * as THREE from 'three/webgpu'

export type Corner = 'FR' | 'FL' | 'RR' | 'RL'
export const cornerOrder: Corner[] = ['FR', 'FL', 'RR', 'RL']

interface Member {
    node: THREE.Object3D
    anchor: THREE.Vector3
    quaternion: THREE.Quaternion
    direction: THREE.Vector3
    length: number
}

interface CornerRig {
    knuckle: THREE.Object3D
    kingpin: THREE.Vector3
    armU: Member
    armL: Member
    ballJointU: THREE.Vector3
    ballJointL: THREE.Vector3
    shockBody: Member
    shockShaft: Member
    spring: Member
    axle: Member
    tierod: Member | null
    /** Tie-rod end on the knuckle, relative to the kingpin centre, at zero steer. */
    steerArm: THREE.Vector3 | null
}

export interface CornerPose {
    /** Kingpin centre in chassis space, after travel + arm arc. */
    kingpin: THREE.Vector3
}

const UP = new THREE.Vector3(0, 1, 0)
const tmpA = new THREE.Vector3()
const tmpB = new THREE.Vector3()
const tmpC = new THREE.Vector3()
const tmpQ = new THREE.Quaternion()
const lowerDelta = new THREE.Quaternion()

function member(node: THREE.Object3D): Member {
    const quaternion = node.quaternion.clone()
    return {
        node,
        anchor: node.position.clone(),
        quaternion,
        direction: UP.clone().applyQuaternion(quaternion),
        length: Number(node.userData.len ?? 0),
    }
}

function restTarget(m: Member): THREE.Vector3 {
    return m.anchor.clone().addScaledVector(m.direction, m.length)
}

/** Point a member from `anchor` toward `target`; optionally stretch it to reach. */
function aim(m: Member, anchor: THREE.Vector3, target: THREE.Vector3, stretch: boolean): void {
    tmpA.subVectors(target, anchor)
    const distance = tmpA.length()
    if (distance < 1e-6) return
    tmpA.divideScalar(distance)
    tmpQ.setFromUnitVectors(m.direction, tmpA)
    m.node.position.copy(anchor)
    m.node.quaternion.multiplyQuaternions(tmpQ, m.quaternion)
    if (stretch && m.length > 0) m.node.scale.set(1, distance / m.length, 1)
}

export class SuspensionRig {
    readonly corners: CornerRig[]
    private readonly steer: { node: THREE.Object3D; quaternion: THREE.Quaternion; ratio: number } | null

    private constructor(corners: CornerRig[], steer: SuspensionRig['steer']) {
        this.corners = corners
        this.steer = steer
    }

    /** Builds a rig from a loaded body, or returns null if the body has no rig nodes. */
    static from(body: THREE.Object3D): SuspensionRig | null {
        const parts = new Map<string, THREE.Object3D>()
        let steer: SuspensionRig['steer'] = null
        body.traverse((node) => {
            const role = node.userData.rig as string | undefined
            if (!role) return
            if (role === 'steer') steer = { node, quaternion: node.quaternion.clone(), ratio: Number(node.userData.ratio ?? 2.5) }
            else parts.set(`${role}_${node.userData.corner}`, node)
        })

        const corners: CornerRig[] = []
        for (const corner of cornerOrder) {
            const get = (role: string) => parts.get(`${role}_${corner}`)
            const knuckle = get('knuckle')
            const required = ['armU', 'armL', 'shockBody', 'shockShaft', 'spring', 'axle'].map(get)
            if (!knuckle || required.some((node) => !node)) return null
            const [armU, armL, shockBody, shockShaft, spring, axle] = required.map((node) => member(node!))
            const tierodNode = get('tierod')
            const tierod = tierodNode ? member(tierodNode) : null
            const kingpin = knuckle.position.clone()
            corners.push({
                knuckle,
                kingpin,
                armU,
                armL,
                ballJointU: restTarget(armU),
                ballJointL: restTarget(armL),
                shockBody,
                shockShaft,
                spring,
                axle,
                tierod,
                steerArm: tierod ? restTarget(tierod).sub(kingpin) : null,
            })
        }
        return new SuspensionRig(corners, steer)
    }

    /**
     * Solve one corner for a vertical wheel travel `dy` (chassis space, + = bump) and a
     * steering angle (rad, about chassis Y). Writes the kingpin centre to `out`.
     */
    solve(index: number, dy: number, steering: number, out: THREE.Vector3): void {
        const c = this.corners[index]

        // Lower ball joint rides the lower arm's arc; the upper one follows (parallel arms).
        const pivotL = c.armL.anchor
        const bjL = tmpB.copy(c.ballJointL)
        bjL.y += dy
        const reach = c.armL.length
        const dx = bjL.x - pivotL.x
        const dyArm = bjL.y - pivotL.y
        const lateral = Math.sqrt(Math.max(reach * reach - dx * dx - dyArm * dyArm, 0))
        const side = Math.sign(c.ballJointL.z - pivotL.z) || 1
        bjL.z = pivotL.z + side * lateral
        const shift = bjL.z - c.ballJointL.z

        out.copy(c.kingpin)
        out.y += dy
        out.z += shift

        aim(c.armL, pivotL, bjL, false)
        tmpC.copy(c.ballJointU)
        tmpC.y += dy
        tmpC.z += shift
        aim(c.armU, c.armU.anchor, tmpC, false)

        // Shock bottom mount is welded to the lower arm: rotate it with the arm.
        lowerDelta.setFromUnitVectors(c.armL.direction, tmpA.subVectors(bjL, pivotL).normalize())
        const bottom = tmpC.copy(c.shockShaft.anchor).sub(pivotL).applyQuaternion(lowerDelta).add(pivotL)
        const top = c.shockBody.anchor
        aim(c.shockBody, top, bottom, false)
        aim(c.shockShaft, bottom, top, false)
        // Spring: top hat (fixed) → lower seat 0.115 m up the shaft from the eye
        const lowerSeat = tmpB.subVectors(top, bottom).normalize().multiplyScalar(0.115).add(bottom)
        aim(c.spring, c.spring.anchor, lowerSeat, true)

        aim(c.axle, c.axle.anchor, out, true)

        if (c.tierod && c.steerArm) {
            const armEnd = tmpB.copy(c.steerArm).applyAxisAngle(UP, steering).add(out)
            aim(c.tierod, c.tierod.anchor, armEnd, true)
        }
    }

    /** Steering wheel turns `ratio` × the road-wheel angle (positive = left, counter-clockwise for the driver). */
    setSteering(angle: number): void {
        if (!this.steer) return
        tmpQ.setFromAxisAngle(UP, angle * this.steer.ratio)
        this.steer.node.quaternion.multiplyQuaternions(this.steer.quaternion, tmpQ)
    }
}
