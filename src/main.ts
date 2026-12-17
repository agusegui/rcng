import * as THREE from 'three/webgpu'
import { CarAudio, type CarSound } from './audio/CarAudio'
import { Announcer } from './combat/Announcer'
import { Reactions } from './combat/Reactions'
import { ArmsVisual } from './combat/ArmsVisual'
import { Combat } from './combat/Combat'
import { Combatant } from './combat/Combatant'
import { pickRivals, Rivals } from './combat/Rivals'
import { Inputs } from './core/Inputs'
import { damp } from './core/maths'
import { Rumble } from './core/Rumble'
import { Phase, Ticker } from './core/Ticker'
import { buildLoadout, buildPaint, loadBuild, saveBuild, type Build, type Terrain, type TrackMix } from './data/build'
import { armors } from './data/arsenal'
import { paintCells } from './data/paint'
import { engineTune, families, stockEngine } from './data/engines'
import { shocks, turboCharges, turbos } from './data/parts'
import { tireOrder, tires, type TireId } from './data/tires'
import { vehicleOrder, vehicles, type VehicleId } from './data/vehicles'
import { callouts } from './data/callouts'
import { voiceProfile, type VoiceProfile } from './data/voices'
import { Physics } from './physics/Physics'
import { VehiclePhysics, type VehicleControls } from './physics/VehiclePhysics'
import { bestLap, COOL_DOWN_SPEED, Race } from './race/Race'
import { Standings } from './race/Standings'
import { FollowCamera } from './render/FollowCamera'
import { TIME } from './render/DayCycle'
import { Stage } from './render/Stage'
import { Builder, engineCategories, type Category, type LapOption } from './ui/Builder'
import { Curtain } from './ui/Curtain'
import { createDebugPanel } from './ui/Debug'
import { Hud } from './ui/hud/Hud'
import { loadArsenal, loadBody, loadEngines, loadTire, loadWeapons } from './vehicle/assets'
import { fitCheck } from './vehicle/fitCheck'
import { Livery } from './vehicle/Livery'
import { Player } from './vehicle/Player'
import { VehicleVisual } from './vehicle/VehicleVisual'
import { maps } from './world/maps'
import { lapPreview } from './world/maps/laps'
import { redMesa } from './world/maps/redMesa'
import { Tent } from './world/Tent'
import { TestTrack } from './world/TestTrack'
import { World } from './world/World'

// ?map=mars → Mars Crater Run; ?map=proving → the 3×3 surface test grid from slice 1.
// Default: the lap last picked in the garage's lap step, else Red Mesa. `?map=` isn't saved.
// ?mode=drive skips the paddock and starts on the grid.
// ?rivals=0 drives alone; ?peace keeps the arsenal bolted on but silent; ?mute starts muted.
const params = new URLSearchParams(location.search)
/** The lap picked in the garage. */
const MAP_KEY = 'rcng.map'
/** Set (this tab only) while a lap switch reloads the page: it comes back under the curtain, on the lap step. */
const SWITCH_KEY = 'rcng.lapSwitch'
const lapSwitch = takeLapSwitch()
/** Down before anything else draws, when the page is coming back from a lap switch. */
const curtain = lapSwitch ? new Curtain(lapSwitch.name, true) : null
const MAP = initialMap()
const PROVING_SPAWN = { position: new THREE.Vector3(0, 2.5, 0), yaw: Math.PI * 0.5 }
/** On the proving grid the rivals are parked target dummies up the start tile, facing back. */
const PROVING_DUMMIES = [
    { position: new THREE.Vector3(-4.5, 2, -9), yaw: -Math.PI * 0.5 },
    { position: new THREE.Vector3(4.5, 2, -11), yaw: -Math.PI * 0.5 },
    { position: new THREE.Vector3(0, 2, -14.5), yaw: -Math.PI * 0.5 },
]
const CAR_KEY = 'rcng.car'
/** The road camera the player last picked (C): 'iso' (default) or 'chase'. `?view=` overrides it. */
const VIEW_KEY = 'rcng.view'
type DriveView = 'iso' | 'chase'
/** The isometric view: ~39° down, a 22° lens from ~54 m, so it reads nearly flat. */
const ISO = { phi: Math.PI * 0.28, radius: 54, fov: 22 }
/** The chase view's distance, which fog and shadows were tuned for. */
const CHASE_RADIUS = 13

type Mode = 'garage' | 'drive'

function initialMap(): string {
    let asked = params.get('map')
    if (asked === null) {
        try {
            asked = localStorage.getItem(MAP_KEY)
        } catch {
            asked = null
        }
    }
    return asked === 'proving' || (asked !== null && Object.hasOwn(maps, asked)) ? asked : redMesa.id
}

function takeLapSwitch(): { name: string } | null {
    try {
        const raw = sessionStorage.getItem(SWITCH_KEY)
        sessionStorage.removeItem(SWITCH_KEY)
        const parsed = JSON.parse(raw ?? 'null') as { name?: unknown } | null
        return parsed && typeof parsed.name === 'string' ? { name: parsed.name } : null
    } catch {
        return null
    }
}

function initialCar(): VehicleId {
    const asked = (params.get('car') ?? localStorage.getItem(CAR_KEY)) as VehicleId | null
    return asked && asked in vehicles ? asked : 'buggy01'
}

const terrains: Terrain[] = ['asphalt', 'dirt', 'whoops', 'sand', 'mud']

async function start() {
    const app = document.querySelector<HTMLElement>('#app')!
    // ?ui=kit: the HUD kit on a bench (every skin, fake signals), no game
    if (params.get('ui') === 'kit') return void import('./ui/hud/Gallery').then(({ showGallery }) => showGallery(app))
    const [stage, physics] = await Promise.all([Stage.create(app), Physics.create()])

    const ticker = new Ticker()
    const inputs = new Inputs()
    const player = new Player(inputs)

    const world = MAP === 'proving' ? null : new World(maps[MAP] ?? redMesa, physics, stage)
    if (!world) new TestTrack(physics, stage.scene)
    // The paddock: on a map it's placed by the MapDef; on the proving grid it sits on the start tile
    let tent = world?.tent ?? null
    if (!tent) {
        tent = new Tent(physics, new THREE.Vector3(-10, 0, 0), 0)
        tent.group.updateMatrixWorld(true)
        stage.scene.add(tent.group)
    }
    const paddock = tent

    let mode: Mode = params.get('mode') === 'drive' ? 'drive' : 'garage'
    let carId = initialCar()
    let build = loadBuild(carId)
    const drivePose = () => (world ? world.gridPose(0) : PROVING_SPAWN)
    const spawn = mode === 'garage' ? paddock.carPose() : drivePose()

    let vehicle = new VehiclePhysics(physics, vehicles[carId], tires[build.tire], spawn.position)
    vehicle.moveTo(spawn.position, spawn.yaw)
    let visual = new VehicleVisual(stage.scene, vehicle, { wake: true })
    const camera = new FollowCamera(stage.camera, stage.renderer.domElement)
    /** Showroom camera: about 32° down onto the open deck (the paddock has no roof any more). */
    const GARAGE_PHI = Math.PI * 0.32
    const GARAGE_RADIUS = 11
    type DebugPane = (ReturnType<typeof createDebugPanel> & { refreshTire?: () => void }) | null
    let debug = createDebugPanel(vehicle) as DebugPane

    const firstBody = await loadBody(vehicles[carId])
    let livery = new Livery(firstBody.object, carId)
    visual.setBody(firstBody.object)

    // ------------------------------------------------------------------ UI
    const mix: TrackMix | null = world
        ? Object.fromEntries(Object.entries(world.track.mix()).filter(([kind]) => terrains.includes(kind as Terrain)))
        : null

    // ------------------------------------------------------------------ combat
    const combat = new Combat(physics, stage.scene, camera, params.has('peace'))
    const me = new Combatant('You', carId, true, '#e0241b')
    me.setLoadout(buildLoadout(build))
    me.bind(vehicle, visual, null, livery.material)
    combat.add(me)

    // ------------------------------------------------------------------ car voices
    const carAudio = new CarAudio(combat.sfx)
    let playerVoice = voiceProfile(carId, build.engine, turbos[build.turbo])
    /** Rivals run their family's stock engine and blower. */
    const rivalVoices = new Map<VehicleId, VoiceProfile>()
    const rivalVoice = (car: VehicleId) => rivalVoices.get(car) ?? rivalVoices.set(car, voiceProfile(car, stockEngine, turbos.blower)).get(car)!
    const cameraRight = new THREE.Vector3()

    // ------------------------------------------------------------------ race + HUD
    const race = world ? new Race(world.track, world.def.id, carId, me.id) : null
    /** Everyone's progress round the lap: the running order on the pod and the console. */
    const standings = world ? new Standings(world.track.length) : null
    const hud = new Hud(app, [{ combatant: me, camera: stage.camera, device: () => inputs.device }], {
        combat,
        race,
        track: world?.track ?? null,
        trackName: world?.def.name ?? null,
        standings,
        backend: stage.backend,
        showStats: params.has('fps') || params.has('debug'),
    })

    // Kill callouts on the message line; the voice pack's reactions to the fight's moments
    const announcer = new Announcer(combat)
    announcer.events.on('callout', (id, by) => hud.callout(callouts[id], id === 'firstBlood' ? null : by))
    const reactions = new Reactions(combat)
    reactions.events.on('moment', (id) => combat.sfx.react(id))

    // ------------------------------------------------------------------ pad
    // Rumble follows the player's view shaking (shots, rockets, blasts, rams), hits taken,
    // landings and the transfer case's clunk. The message line says when a pad comes and goes. It
    // also says when the game is silent: a pad press can't start the browser's audio, only a
    // click or a key can.
    const rumble = new Rumble(inputs)
    combat.events.on('jolt', (amount) => rumble.jolt(amount))
    combat.events.on('hit', (target, _by, amount) => {
        // A round (3.5) is a tap and a rocket (16) a punch. Sprayed at 15 a second, it's a steady buzz, not a roar.
        if (target === me) rumble.add(Math.min(0.5, amount / 40), Math.min(0.5, 0.06 + amount / 25))
    })
    window.addEventListener('gamepadconnected', ({ gamepad }) => {
        if (gamepad.mapping !== 'standard') return hud.notice('PAD: TRY CHROME', 4)
        const silent = !combat.sfx.muted && combat.sfx.bus?.context.state !== 'running'
        hud.notice(silent ? 'CLICK FOR SOUND' : 'CONTROLLER ON', silent ? 4 : 2.4)
    })
    window.addEventListener('gamepaddisconnected', ({ gamepad }) => {
        if (gamepad.mapping === 'standard') hud.notice('CONTROLLER OFF')
    })
    /** Seconds with no wheel on the ground: a jump's landing is felt by how long it flew. */
    let airborne = 0

    /**
     * Turbo charges: a whoosh when one lights, the HUD's lamps flash red on an empty tank; where
     * there's no lap they trickle back. Drive-mode shifts: the transfer case's clunk (the HUD's
     * lamps read the shift from the car).
     */
    function wireCharges(): void {
        vehicle.chargeRegen = world ? 0 : turboCharges.regen
        vehicle.onCharge = (lit) => {
            hud.flashCharge(lit ? 'lit' : 'empty')
            if (lit) combat.sfx.turbo()
            else combat.sfx.dry()
        }
        vehicle.onShift = (driveMode) => {
            combat.sfx.shift(driveMode === 'low')
            rumble.add(0.15, 0.1)
        }
    }
    wireCharges()
    const rivals = params.get('rivals') === '0' ? null : new Rivals(physics, stage.scene, combat, world?.track ?? null)
    void rivals?.spawn(
        pickRivals(carId, vehicleOrder, 3, (params.get('rivals') ?? '').toLowerCase().split(',').filter(Boolean)),
        world ? [1, 2, 3].map((slot) => world.gridPose(slot)) : PROVING_DUMMIES,
    ).then(() => exposeDev())

    /** The player's arsenal: brackets, gun, pods and armour for the current car (async, newest wins). */
    let arms: ArmsVisual | null = null
    let armsToken = 0
    async function mountArms() {
        const token = ++armsToken
        const car = carId
        const [weapons, carArms] = await Promise.all([loadWeapons(), loadArsenal(car)])
        if (token !== armsToken || car !== carId) return
        combat.setLibrary(weapons)
        arms?.dispose()
        arms = weapons ? new ArmsVisual(vehicles[car], weapons, carArms) : null
        if (arms) visual.root.add(arms.group)
        me.bind(vehicle, visual, arms, livery.material)
        previewArmor()
    }
    /** Hovering an armour card tries it on; otherwise the fitted kit shows. */
    function previewArmor() {
        arms?.showArmor(armors[partsPreview?.armor ?? build.armor].pieces)
    }
    /** Every lap for the lap step, judged on the same terrains as the loaded one. */
    const laps: LapOption[] = Object.values(maps).map((def) => {
        const preview = lapPreview(def)
        return { ...preview, mix: Object.fromEntries(Object.entries(preview.mix).filter(([kind]) => terrains.includes(kind as Terrain))) }
    })
    const builder = new Builder(app, {
        cars: vehicleOrder.map((id) => vehicles[id]),
        track: world && mix ? { name: world.def.name, mix } : null,
        laps,
        lapId: world?.def.id ?? null,
        bestLap,
        onSelectLap: (id) => switchLap(id),
        goLabel: world ? 'Race' : 'Drive',
        onSelectCar: (id) => void selectCar(id),
        onChange: (change) => setBuild(change),
        onGo: () => enterDrive(),
        onCategory: (category) => showBay(category),
        onPreview: (change) => {
            partsPreview = change
            void fitParts()
            previewArmor()
        },
    })

    /**
     * A lap picked in the garage: remember it and reload into that world's paddock behind the
     * curtain. A world isn't swapped in place: its terrain, colliders, race, rivals' line and the
     * HUD's map are all built for one lap, and a fresh page builds the next in under a second.
     * The page comes back on the lap step with the same car. A `?map=` (or `?car=`) in the address
     * follows the switch, so the address stays true; `?mode=` goes (it's back to the garage).
     */
    let switchingLap = false
    function switchLap(id: string) {
        if (switchingLap || id === world?.def.id || !Object.hasOwn(maps, id)) return
        switchingLap = true
        const url = new URL(location.href)
        try {
            localStorage.setItem(MAP_KEY, id)
            sessionStorage.setItem(SWITCH_KEY, JSON.stringify({ name: maps[id].name }))
        } catch {
            url.searchParams.set('map', id) // no storage: the address carries it
        }
        if (url.searchParams.has('map')) url.searchParams.set('map', id)
        if (url.searchParams.has('car')) url.searchParams.set('car', carId)
        url.searchParams.delete('mode')
        // Flags stay bare (?mute, not ?mute=)
        url.search = [...url.searchParams].map(([key, value]) => (value ? `${key}=${encodeURIComponent(value)}` : key)).join('&')
        void new Curtain(maps[id].name, false).close().then(() => location.replace(url))
    }

    // ------------------------------------------------------------------ build

    /** Tire models load async; a newer swap wins. */
    let tireToken = 0
    async function mountTire(id: TireId) {
        const token = ++tireToken
        const loaded = await loadTire(tires[id])
        if (token === tireToken) visual.setTire(loaded.object)
    }

    /** Engine and turbo models: the fitted ones, or the hovered card's while it's previewed. */
    let partsPreview: Partial<Build> | null = null
    let partsToken = 0
    async function fitParts() {
        const token = ++partsToken
        const car = carId
        const library = await loadEngines(car) // per car, cached after the first load
        if (!library || token !== partsToken || car !== carId) return
        const engine = partsPreview?.engine ?? build.engine
        visual.setParts(library, engine, turbos[partsPreview?.turbo ?? build.turbo], families[car].cams[engine.cams].cover)
    }

    /** Push the build to physics, visuals, paint and UI. */
    function applyBuild(previous?: Build) {
        const engine = engineTune(carId, build.engine)
        const turbo = turbos[build.turbo]
        const shock = shocks[build.shocks]
        const tire = tires[build.tire]
        if (!previous || previous.tire !== build.tire) {
            vehicle.setTire(tire)
            void mountTire(build.tire)
            debug?.refreshTire?.()
        }
        vehicle.setParts({ engine, turbo, shocks: shock })
        void fitParts()
        playerVoice = voiceProfile(carId, build.engine, turbo)
        const refitted = previous && (previous.turbo !== build.turbo || (['block', 'cams', 'intake'] as const).some((slot) => previous.engine[slot] !== build.engine[slot]))
        if (refitted) carAudio.blip() // hear the new part

        const paint = buildPaint(carId, build)
        livery.apply({ ...(paint ? paintCells(carId, paint) : {}), ...(shock.coil ? { coil: shock.coil } : {}) })

        me.setLoadout(buildLoadout(build)) // also sets the car's load (armour weight)
        previewArmor()

        builder.setState(vehicles[carId], build)
        saveBuild(carId, build)
    }

    function setBuild(change: Partial<Build>) {
        const previous = build
        build = { ...build, ...change, custom: { ...build.custom, ...change.custom } }
        applyBuild(previous)
    }
    applyBuild()

    /**
     * Swap the whole car: physics body, visual, livery and debug panel are rebuilt for the
     * new spec, and the car's own saved build comes back with it.
     */
    let swapping = 0
    async function selectCar(id: VehicleId) {
        if (id === carId) return
        const token = ++swapping
        const spec = vehicles[id]
        const nextBuild = loadBuild(id)
        const [body] = await Promise.all([loadBody(spec), loadTire(tires[nextBuild.tire])])
        if (token !== swapping) return
        const pose =
            mode === 'garage'
                ? garagePose()
                : world
                  ? world.gridPose(0)
                  : { position: vehicle.position.clone().setY(vehicle.position.y + 0.6), yaw: Math.atan2(-vehicle.forward.z, vehicle.forward.x) }

        vehicle.dispose()
        visual.dispose()
        debug?.dispose()
        vehicle = new VehiclePhysics(physics, spec, tires[nextBuild.tire], pose.position)
        vehicle.moveTo(pose.position, pose.yaw)
        visual = new VehicleVisual(stage.scene, vehicle, { wake: true })
        livery = new Livery(body.object, id) // before setBody: the rig's knuckles leave the body tree
        visual.setBody(body.object)
        debug = createDebugPanel(vehicle) as DebugPane
        wireCharges()
        arms?.dispose()
        arms = null
        me.bind(vehicle, visual, null, livery.material)

        carId = id
        build = nextBuild
        localStorage.setItem(CAR_KEY, id)
        partsPreview = null
        applyBuild()
        carAudio.blip() // the new car's engine catches
        void mountArms()
        showBay(builder.currentCategory)
        race?.setProfile(id)
        if (mode === 'drive' && world && camera.chase) camera.lookAlong(Math.cos(pose.yaw), -Math.sin(pose.yaw))
        exposeDev()
    }

    // ------------------------------------------------------------------ race
    if (world && race) {
        document.body.classList.add('has-race')
        race.events.on('lights', (count, green) => world.scenery.setStartLights(count, green))
        // A lap completed at the line fills the turbo back up
        race.events.on('lap', () => {
            vehicle.refillCharges()
            hud.flashCharge('refill')
        })
        // The flag: a car home keeps its place in the running order and leaves the fight for its
        // cool-down lap (rivals slow themselves; the player's throttle is capped in `controls`)
        race.events.on('finisher', (finisher, place) => {
            standings?.finish(finisher.id)
            const car = combat.combatants.find((c) => c.id === finisher.id)
            if (!car) return
            car.retired = true
            if (place === 1 && car !== me) race.events.emit('message', `${car.name.toUpperCase()} WINS`, 'info')
        })
        race.events.on('results', (rows) => {
            const name = (id: number) => combat.combatants.find((c) => c.id === id)?.name ?? `#${id}`
            console.info(`[race] ${world.def.name}: ${rows.map((r) => `${r.place}. ${name(r.id)} ${r.finished ? r.time!.toFixed(2) : `~${r.projected.toFixed(1)}${r.lapsDown ? ` (+${r.lapsDown} lap)` : ''}`}`).join(' · ')}`)
        })
        // Back on the grid (a restart, a new car): everyone races again
        race.events.on('state', (state) => {
            if (state !== 'grid') return
            for (const c of combat.combatants) c.retired = false
        })
    }

    const place = (pose: { position: THREE.Vector3; yaw: number }) => {
        vehicle.moveTo(pose.position, pose.yaw)
        if (mode === 'drive' && camera.chase) camera.lookAlong(Math.cos(pose.yaw), -Math.sin(pose.yaw))
    }
    /** A pose on the lap, lifted clear of whatever ground is really there (crests stand above the road line). */
    const lapPose = (distance: number) => {
        const pose = world!.track.poseAt(distance)
        physics.clearOfGround(pose.position)
        return pose
    }
    const respawn = () => {
        if (mode === 'garage') place(garagePose())
        else if (world && race) place(lapPose(race.respawnDistance()))
        else place(PROVING_SPAWN)
    }
    /** Everyone back to the start, whole: the lap, the rivals, the fight. */
    const restart = () => {
        vehicle.resetCharges()
        vehicle.setMode('high', true)
        combat.reset()
        announcer.reset()
        reactions.reset()
        rivals?.reset()
        standings?.reset()
        if (!world || !race) return place(PROVING_SPAWN)
        race.reset()
        world.track.marks?.clear(stage.renderer)
        world.dust?.clear()
        place(world.gridPose(0))
    }
    /** After a wreck: back on the road where it happened (the race's respawn point on a lap). */
    combat.respawner = (c) => {
        if (!c.isPlayer) return rivals?.respawn(c)
        if (world && race) return place(lapPose(race.respawnDistance()))
        place({ position: vehicle.position.clone().setY(vehicle.position.y + 1), yaw: Math.atan2(-vehicle.forward.z, vehicle.forward.x) })
    }

    // ------------------------------------------------------------------ showroom

    /**
     * The engine and turbo tabs open the hood (the camera moves in to look), and a
     * rear-engined car turns round on the deck — a turntable spin — to show its bay.
     */
    let bayOpen = false
    let bayFramed = '' // the car the camera last framed an open bay for
    let showYaw = 0
    let spin = { from: 0, to: 0, t: 1 }
    function showBay(category: Category) {
        const bay = vehicles[carId].bay
        const open = mode === 'garage' && !!bay && engineCategories.includes(category)
        visual.setHoodOpen(open)
        const yaw = open && bay?.rear ? Math.PI : 0
        if (yaw !== spin.to) spin = { from: showYaw, to: yaw, t: 0 }
        // In close, looking down into the bay (see cameraTarget) from inside the bunting line
        const framing = open ? carId : ''
        if (framing !== bayFramed && mode === 'garage') {
            if (open && bay) {
                const view = paddock.bayView(Math.abs(bay.engine.x), 1.085 + bay.engine.y + BAY_LOOK)
                camera.glideTo(Math.PI / 2 - view.elevation, view.radius)
            } else camera.glideTo(GARAGE_PHI, GARAGE_RADIUS)
        }
        bayOpen = open
        bayFramed = mode === 'garage' ? framing : ''
    }
    /** Eased turntable: slow out, slow in. */
    function turnTable(dt: number) {
        paddock.setTurntable(showYaw) // the deck's disc turns with the car
        if (mode !== 'garage' || spin.t >= 1) return
        spin.t = Math.min(1, spin.t + dt / 1.6)
        const k = spin.t * spin.t * (3 - 2 * spin.t)
        showYaw = spin.from + (spin.to - spin.from) * k
        vehicle.setYaw(paddock.yaw + showYaw)
    }
    /** The camera's target: the car, drifting to the engine (0.3 m up from its base) while the bay is open. */
    const BAY_LOOK = 0.3
    let bayFocus = 0
    const bayPoint = new THREE.Vector3()
    const cameraFocus = new THREE.Vector3()
    function cameraTarget(dt: number): THREE.Vector3 {
        const bay = vehicles[carId].bay
        bayFocus += ((bayOpen && bay ? 1 : 0) - bayFocus) * damp(2.5, dt)
        if (!bay || bayFocus < 1e-3) return vehicle.position
        bayPoint.set(bay.engine.x, bay.engine.y + BAY_LOOK - camera.lookHeight, 0).applyQuaternion(visual.root.quaternion).add(visual.root.position)
        return cameraFocus.lerpVectors(vehicle.position, bayPoint, bayFocus)
    }
    const garagePose = () => {
        const pose = paddock.carPose()
        pose.yaw += showYaw
        return pose
    }

    // ------------------------------------------------------------------ modes

    /** The paddock: car on the deck, showroom camera, builder open. */
    function enterGarage() {
        mode = 'garage'
        race?.reset()
        combat.reset()
        announcer.reset()
        reactions.reset()
        rivals?.reset()
        standings?.reset()
        world?.scenery.setStartLights(0)
        place(garagePose())
        stage.setTilt(true)
        const out = { x: Math.cos(paddock.yaw), z: -Math.sin(paddock.yaw) }
        camera.chase = false
        camera.iso = null
        stage.setViewDistance(0)
        // A front three-quarter view that drifts across the opening, never round the sides
        camera.showroom = { heading: Math.atan2(out.x, out.z) + 0.2, swayRange: 0.38 }
        camera.theta = camera.showroom.heading + 0.25
        camera.phi = GARAGE_PHI
        camera.radius = GARAGE_RADIUS
        camera.lookHeight = 0.45
        stage.setFraming(-0.03, 0.11)
        document.body.classList.add('is-garage')
        builder.setVisible(true)
        hud.setVisible(false)
        showBay(builder.currentCategory)
    }

    // ------------------------------------------------------------------ road camera

    let driveView: DriveView = params.get('view') === 'chase' ? 'chase' : params.get('view') === 'iso' ? 'iso' : localStorage.getItem(VIEW_KEY) === 'chase' ? 'chase' : 'iso'
    /**
     * The isometric view looks along a fixed compass diagonal: 45° round from straight behind the
     * start, so the opening run goes diagonally up the screen and the camera never turns after.
     */
    const isoAzimuth = () => {
        const yaw = drivePose().yaw
        return Math.atan2(-Math.cos(yaw), Math.sin(yaw)) - Math.PI / 4
    }
    function applyDriveView() {
        const iso = driveView === 'iso'
        camera.iso = iso ? { azimuth: isoAzimuth(), ...ISO } : null
        camera.chase = !iso && !!world
        if (!iso) {
            camera.phi = Math.PI * (world ? 0.34 : 0.3)
            camera.radius = world ? CHASE_RADIUS : 11
        }
        stage.setViewDistance(iso ? ISO.radius - CHASE_RADIUS : 0)
        stage.setTilt(iso)
    }

    /** Out of the tent: onto the grid (a lap) or the proving start tile. */
    function enterDrive() {
        mode = 'drive'
        camera.showroom = null
        camera.lookHeight = 0
        applyDriveView()
        stage.setFraming(0, 0)
        document.body.classList.remove('is-garage')
        builder.setVisible(false)
        hud.setVisible(true)
        showBay(builder.currentCategory) // closes up
        showYaw = 0
        spin = { from: 0, to: 0, t: 1 }
        if (world && race) restart()
        else {
            vehicle.setMode('high', true)
            place(PROVING_SPAWN)
        }
    }

    void mountArms()
    if (lapSwitch) builder.setCategory('lap') // back from a lap switch: on the lap step
    if (mode === 'garage') enterGarage()
    else enterDrive()

    /**
     * ← → in the garage. On the lap step each one loads a lap, so after a switch they wait for
     * the curtain and half a second more: a key or stick still held from the last pick would
     * otherwise chain one reload into the next.
     */
    let lapStepsFrom = curtain ? Infinity : 0
    const stepCard = (step: number) => {
        if (builder.currentCategory === 'lap' && performance.now() < lapStepsFrom) return
        builder.stepCard(step)
    }

    inputs.events.on('action', (name, state) => {
        if (!state.active) return
        if (name === 'nextVehicle') return void selectCar(vehicleOrder[(vehicleOrder.indexOf(carId) + 1) % vehicleOrder.length])
        if (name === 'nextTire') return setBuild({ tire: tireOrder[(tireOrder.indexOf(build.tire) + 1) % tireOrder.length] })
        if (name === 'previousTire') return setBuild({ tire: tireOrder[(tireOrder.indexOf(build.tire) - 1 + tireOrder.length) % tireOrder.length] })
        if (name === 'respawn') return respawn()
        if (name === 'mute') return hud.notice(combat.sfx.toggleMute() ? 'SOUND OFF' : 'SOUND ON')
        if (name === 'voices') return hud.notice(combat.sfx.toggleVoices() ? 'VOICES ON' : 'VOICES OFF')
        if (name === 'time') return void hud.notice(stage.cycle ? stage.cycle.nextMode() : TIME ? 'TIME: FIXED HERE' : 'TIME: OFF')
        if (name === 'jump') return vehicle.upsideDownRatio > 0.3 ? vehicle.unflip() : void vehicle.jump()

        if (mode === 'garage') {
            // The builder takes the arrows; Enter / G leave the tent
            if (name === 'left') stepCard(-1)
            if (name === 'right') stepCard(1)
            if (name === 'forward') builder.stepCategory(-1)
            if (name === 'backward') builder.stepCategory(1)
            if (name === 'restart' || name === 'garage' || name === 'accept') enterDrive()
            return
        }

        if (name === 'garage') enterGarage()
        if (name === 'driveMode') vehicle.toggleMode()
        if (name === 'camera') {
            driveView = driveView === 'iso' ? 'chase' : 'iso'
            localStorage.setItem(VIEW_KEY, driveView)
            applyDriveView()
        }
        if (name === 'restart') {
            if (race?.state === 'grid') race.arm()
            else restart()
        }
        if (name === 'forward' && race?.state === 'grid') race.arm()
    })

    // The pad's left stick steps the paddock's menus as the arrows do (it repeats while held)
    inputs.events.on('nav', (direction) => {
        if (mode !== 'garage') return
        if (direction === 'left' || direction === 'right') stepCard(direction === 'left' ? -1 : 1)
        else builder.stepCategory(direction === 'up' ? -1 : 1)
    })

    // Held on the grid until the lights go green (brake on, clutch in: steering and revs free), and
    // parked in the tent.
    const gridHold: VehicleControls = { accelerating: 0, steering: 0, braking: 1, boosting: 0, clutch: true, suspensions: ['low', 'low', 'low', 'low'] }
    const parked: VehicleControls = { accelerating: 0, steering: 0, braking: 1, boosting: 0, suspensions: ['low', 'low', 'low', 'low'] }
    /** After the flag: the player still drives, at a cruise and without turbo (out of the way of the race). */
    const coolDown: VehicleControls = { ...parked }
    const controls = () => {
        if (mode === 'garage') {
            parked.suspensions = player.controls.suspensions // hydraulics still work: show off the shocks
            return parked
        }
        if (race?.state === 'finished') {
            Object.assign(coolDown, player.controls)
            coolDown.boosting = 0
            // ...but not on a jump's run-up: a cruise is too slow to clear the gap
            const hit = world?.track.nearest(vehicle.position.x, vehicle.position.z, 40)
            const runUp = hit ? world!.track.nearGap(world!.track.samples[hit.index].distance) : false
            if (!runUp && vehicle.speed > COOL_DOWN_SPEED && coolDown.accelerating > 0) coolDown.accelerating = 0
            return coolDown
        }
        if (!race?.holding) return player.controls
        gridHold.steering = player.controls.steering
        gridHold.accelerating = Math.max(0, player.controls.accelerating)
        gridHold.suspensions = player.controls.suspensions
        return gridHold
    }
    const travel = new THREE.Vector3()

    ticker.on(Phase.inputs, () => {
        inputs.update()
        rumble.update(ticker.delta)
    })
    /** Lights green and out of the tent: the weapons are live. */
    const fighting = () => mode === 'drive' && !race?.holding
    ticker.on(Phase.player, () => {
        player.update()
        me.intent.gun = player.fire.gun
        me.intent.rockets = player.fire.rockets
        me.intent.bombs = player.fire.bombs
        combat.active = fighting()
    })
    ticker.on(Phase.vehiclePre, () => {
        turnTable(ticker.delta)
        vehicle.updatePrePhysics(controls(), ticker)
        // The road's relief in the hands (?relief): washboard buzzes the light motor, holes thump
        if (mode === 'drive' && vehicle.reliefRate) rumble.add(vehicle.reliefRate * 0.4, vehicle.reliefRate * 0.9)
        rivals?.updatePre(ticker, mode !== 'drive' || !!race?.holding, fighting())
    })
    ticker.on(Phase.physics, () => physics.step(ticker.deltaScaled))
    ticker.on(Phase.vehiclePost, () => {
        vehicle.updatePostPhysics(ticker)
        travel.copy(vehicle.velocity).divideScalar(Math.max(ticker.delta, 1e-4))
        if (vehicle.position.y < (world?.def.floor ?? -20)) respawn()
        if (vehicle.wheelsInContact === 0) airborne += ticker.delta
        else {
            const landing = mode === 'drive' && airborne > 0.35 ? Math.min(1, airborne - 0.25) : 0
            if (landing) rumble.add(0.2 + 0.5 * landing, 0.1 + 0.3 * landing)
            airborne = 0
        }
        if (mode === 'drive') race?.update(ticker.delta, vehicle.position, travel)
        rivals?.updatePost(ticker)
        // ?dust: every car's wheels throw up the ground
        if (world?.dust && mode === 'drive') {
            world.dust.kick(vehicle, ticker.delta)
            rivals?.list.forEach((rival) => world.dust?.kick(rival.vehicle, ticker.delta))
        }
        // ?trail: every car's tyres mark the road
        if (world?.track.marks && mode === 'drive') {
            world.track.marks.record(vehicle.wheels, vehicle.slide)
            rivals?.list.forEach((rival) => world.track.marks?.record(rival.vehicle.wheels, rival.vehicle.slide))
        }
        if (mode === 'drive' && world && race && standings) {
            standings.track(me.id, race.distance, ticker.elapsed)
            rivals?.list.forEach((rival) => standings.track(rival.combatant.id, rival.distance(world.track), ticker.elapsed))
            race.classify(rivals?.list.map((rival) => ({ id: rival.combatant.id, progress: standings.progressOf(rival.combatant.id) })) ?? [])
        }
        // Low-g worlds: lighter gravity only while a car has no wheel on the ground
        if (world) {
            world.airborne(vehicle)
            rivals?.list.forEach((rival) => world.airborne(rival.vehicle))
        }
        combat.update(ticker.delta, ticker.deltaScaled)
        const rear = vehicle.wheels.slice(2).find((wheel) => wheel.inContact)
        combat.sfx.slide(mode === 'drive' && rear ? vehicle.slide : 0, rear?.surface ?? 'asphalt')
        const sounds: CarSound[] = [{ vehicle, controls: controls(), profile: playerVoice, player: true }]
        if (mode === 'drive') rivals?.list.forEach((rival) => sounds.push({ vehicle: rival.vehicle, controls: rival.controls, profile: rivalVoice(rival.cast.car), player: false }))
        carAudio.update(sounds, vehicle, cameraRight.setFromMatrixColumn(stage.camera.matrixWorld, 0), mode === 'drive', ticker.delta)
    })
    ticker.on(Phase.visuals, () => {
        visual.update(controls(), ticker)
        rivals?.updateVisuals(ticker)
        combat.updateVisuals(ticker.delta)
    })
    ticker.on(Phase.camera, () => {
        stage.updateFraming(ticker.delta)
        camera.look(inputs.look.x, inputs.look.y, ticker.delta)
        camera.boost = mode === 'drive' ? vehicle.boostLevel : 0
        camera.update(cameraTarget(ticker.delta), ticker.delta, travel)
        stage.followShadow(mode === 'drive' ? camera.focusPoint : vehicle.position)
    })
    ticker.on(Phase.ui, () => {
        if (mode !== 'drive') return
        hud.update(ticker.delta, ticker.elapsed, ticker.scale, camera.theta)
    })
    ticker.on(Phase.render, () => {
        world?.track.marks?.flush(stage.renderer)
        world?.dust?.update(ticker.delta, stage.camera)
        stage.render()
    })

    await stage.renderer.setAnimationLoop((time) => ticker.update(time))
    // A few frames in (the first ones compile the new world's shaders), lift the curtain
    if (curtain) {
        let frames = 0
        const wait = () => {
            if (++frames < 4) return void requestAnimationFrame(wait)
            curtain.lift()
            lapStepsFrom = performance.now() + 500
        }
        requestAnimationFrame(wait)
    }

    function exposeDev() {
        if (!import.meta.env.DEV) return
        Object.assign(window, {
            rcng: {
                stage, physics, vehicle, visual, player, ticker, world, race, camera, builder, livery, tent: paddock,
                combat, rivals, me, arms, hud, standings, carAudio, announcer, reactions, inputs, rumble,
                selectCar, setBuild, enterGarage, enterDrive, showBay, fitCheck,
                get build() { return build },
                get mode() { return mode },
            },
        })
    }
    exposeDev()
}

start().catch((error) => {
    console.error(error)
    curtain?.lift()
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:24px;color:#e0241b">${String(error)}</pre>`)
})
