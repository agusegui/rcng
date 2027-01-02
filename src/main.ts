import * as THREE from 'three/webgpu'
import { CarAudio, type CarSound } from './audio/CarAudio'
import { Music } from './audio/Music'
import { Announcer } from './combat/Announcer'
import { Reactions } from './combat/Reactions'
import { ArmsVisual } from './combat/ArmsVisual'
import { Combat } from './combat/Combat'
import { Combatant } from './combat/Combatant'
import { pickRivals, Rivals, type Rival } from './combat/Rivals'
import { Inputs, padName, padStyle, setPadLayer, type ActionName, type Device, type InputSource, type NavDirection } from './core/Inputs'
import { damp } from './core/maths'
import { Pads } from './core/Pads'
import { Rumble } from './core/Rumble'
import { Phase, Ticker } from './core/Ticker'
import { buildLoadout, buildPaint, loadBuild, saveBuild, type Build, type Terrain, type TrackMix } from './data/build'
import { armors } from './data/arsenal'
import { padCap } from './data/controls'
import { paintCells } from './data/paint'
import { engineTune, families, stockEngine } from './data/engines'
import { shocks, turboCharges, turbos } from './data/parts'
import { tireOrder, tires, type TireId } from './data/tires'
import type { SurfaceId } from './data/surfaces'
import { vehicleOrder, vehicles, type VehicleId } from './data/vehicles'
import { callouts, calloutVoices } from './data/callouts'
import {
    buy,
    cupLap,
    cupLaps,
    FREE,
    gameMode,
    modeNames,
    savedMode,
    saveMode,
    type GameMode,
    fit,
    leaveSeat,
    loadCareer,
    owns,
    payouts,
    prizeLabels,
    rivalPlan,
    rivalRacer,
    rivalShop,
    saveCareer,
    sell,
    settleRound,
    vaultBuild,
    vaultOf,
    type Payout,
    type RacerId,
    type RoundResult,
} from './data/economy'
import { voiceProfile, type VoiceProfile } from './data/voices'
import { Physics } from './physics/Physics'
import { VehiclePhysics, type VehicleControls } from './physics/VehiclePhysics'
import { bestLap, COOL_DOWN_SPEED, Race, type Classified, type LapRun } from './race/Race'
import { RaceCalls } from './race/RaceCalls'
import { Standings } from './race/Standings'
import { RaceTally, type RaceSummary } from './race/Tally'
import { loadViews, saveViews, type DriveView } from './render/cameraViews'
import { FollowCamera } from './render/FollowCamera'
import { TIME } from './render/DayCycle'
import { AutoQuality, pickQuality, quality } from './render/quality'
import { Stage, type StageView } from './render/Stage'
import { Builder, engineCategories, type Category, type LapOption } from './ui/Builder'
import { CameraPanel } from './ui/CameraPanel'
import { PauseMenu } from './ui/PauseMenu'
import { Curtain } from './ui/Curtain'
import { createDebugPanel } from './ui/Debug'
import { Hud, type Seat as HudSeat } from './ui/hud/Hud'
import { formatTime } from './ui/hud/messages'
import type { StripKind } from './ui/hud/KeyStrip'
import { playerColors, skinVars } from './ui/kit/skins'
import { ResultSlip, type SlipData, type SlipRow } from './ui/ResultSlip'
import { SeatsPanel } from './ui/SeatsPanel'
import { loadArsenal, loadBody, loadEngines, loadTire, loadWeapons } from './vehicle/assets'
import { fitCheck } from './vehicle/fitCheck'
import { Livery } from './vehicle/Livery'
import { Player } from './vehicle/Player'
import { rigCar, type CarRig } from './vehicle/rigCar'
import { VehicleVisual } from './vehicle/VehicleVisual'
import { firstLap, maps } from './world/maps'
import { lapPreview } from './world/maps/laps'
import { Tent } from './world/Tent'
import { TestTrack } from './world/TestTrack'
import { World } from './world/World'
import { loadSetKit } from './world/sets'
import { Podium, PODIUM_URL } from './world/Podium'

// ?map=mars → Mars Crater Run; ?map=proving → the 3×3 surface test grid from slice 1.
// Default: the lap last picked in the garage's lap step, else the first (The Desk). `?map=` isn't saved.
// ?mode=drive skips the paddock and starts on the grid.
// ?rivals=0 drives alone; ?peace keeps the arsenal bolted on but silent; ?mute starts muted.
// ?players=2…4 opens with that many at the screen (P2 on the keyboard's right half, P3 and P4 on pads).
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
/** The view distance fog and shadows were tuned for (the first chase view's): a view further out pushes both back. */
const TUNED_DISTANCE = 13

type Mode = 'garage' | 'drive'

/** Split screen: at most four at the screen, and the field is always four cars (a rival sits out for each player). */
const MAX_SEATS = 4
const FIELD = 4
/** Set (this tab only): who else was at the screen, so a lap switch's reload keeps them. */
const SEATS_KEY = 'rcng.seats'
interface GuestSave {
    car: VehicleId
    source: InputSource
    /** Its pad's name: after a reload the browser hides every pad until it's pressed. */
    pad?: string | null
}
/** P1's pad, kept with them. */
const PAD_KEY = 'rcng.pad'

function initialMap(): string {
    let asked = params.get('map')
    if (asked === null) {
        try {
            asked = localStorage.getItem(MAP_KEY)
        } catch {
            asked = null
        }
    }
    return asked === 'proving' || (asked !== null && Object.hasOwn(maps, asked)) ? asked : firstLap.id
}

/** `open`: the step the paddock comes back on (the parts, on from a race's result). */
type SwitchStep = 'mode' | 'lap' | 'tire'
function takeLapSwitch(): { name: string; open: SwitchStep } | null {
    try {
        const raw = sessionStorage.getItem(SWITCH_KEY)
        sessionStorage.removeItem(SWITCH_KEY)
        const parsed = JSON.parse(raw ?? 'null') as { name?: unknown; open?: unknown } | null
        return parsed && typeof parsed.name === 'string' ? { name: parsed.name, open: parsed.open === 'mode' || parsed.open === 'tire' ? parsed.open : 'lap' } : null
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
    const def = MAP === 'proving' ? null : (maps[MAP] ?? firstLap)
    // The lap's set kit (start arch, paddock) loads alongside the renderer, so the world stands whole at once
    const [stage, physics, sets] = await Promise.all([Stage.create(app), Physics.create(), loadSetKit(def?.sets?.url)])

    const ticker = new Ticker()
    const inputs = new Inputs()
    const player = new Player(inputs)

    const world = def ? new World(def, physics, stage, sets) : null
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
    /** The car on the deck (and P1's on the road): whoever is at the paddock's bench. P1's own is `p1.pick`. */
    let carId = initialCar()
    // The cup (data/economy.ts): every racer's vault, builds and the round. Free Range: the free garage
    const career = loadCareer()
    const seatRacer = (index: number): RacerId => `p${index + 1}`
    /** A car's build: the vault's (owned parts only) in the cup, the free garage's in Free Range. */
    const carBuild = (car: VehicleId, index = 0) => (FREE ? loadBuild(car) : vaultBuild(vaultOf(career, seatRacer(index)), car))
    let build = carBuild(carId)
    const drivePose = () => (world ? world.gridPose(0) : PROVING_SPAWN)
    const spawn = mode === 'garage' ? paddock.carPose() : drivePose()

    let vehicle = new VehiclePhysics(physics, vehicles[carId], tires[build.tire], spawn.position)
    vehicle.moveTo(spawn.position, spawn.yaw)
    let visual = new VehicleVisual(stage.scene, vehicle, { wake: true, player: true })
    const camera = new FollowCamera(stage.camera, stage.renderer.domElement)
    /** Showroom camera: about 32° down onto the open deck (the paddock has no roof any more). */
    const garageView = world?.def.paddock?.view
    const GARAGE_PHI = garageView ? Math.PI / 2 - THREE.MathUtils.degToRad(garageView.pitch) : Math.PI * 0.32
    const GARAGE_RADIUS = garageView?.distance ?? 11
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
    const combat = new Combat(physics, stage.scene, params.has('peace'))
    const me = new Combatant('You', carId, true, '#e0241b')
    me.setLoadout(buildLoadout(build))
    me.bind(vehicle, visual, null, livery.material)
    combat.add(me)

    // ------------------------------------------------------------------ car voices
    const carAudio = new CarAudio(combat.sfx)
    const music = new Music(combat.sfx)
    music.setLap(MAP === 'proving' ? firstLap.id : MAP) // the proving grid plays the first lap's song
    let playerVoice = voiceProfile(carId, build.engine, turbos[build.turbo])
    /** A rival's engine note: its cup build's engine and turbo, or its family's stock engine and blower. */
    const rivalVoices = new Map<Rival, VoiceProfile>()
    const rivalVoice = (rival: Rival) =>
        rivalVoices.get(rival) ??
        rivalVoices.set(rival, voiceProfile(rival.cast.car, rival.build?.engine ?? stockEngine, turbos[rival.build?.turbo ?? 'blower'])).get(rival)!
    const cameraRight = new THREE.Vector3()

    // ------------------------------------------------------------------ race + HUD
    const race = world ? new Race(world.track, world.def.id) : null
    /** Everyone's progress round the lap: the running order on the pod and the console. */
    const standings = world ? new Standings(world.track.length) : null
    /** The lap announcer, and the running order's calls (the voices say them: see the fight's below). */
    const raceCalls = race ? new RaceCalls(race) : null

    // ------------------------------------------------------------------ seats
    // Who's at the screen. P1 (seats[0]) drives the garage's car, with the keyboard and the first pad
    // touched. Split screen: up to three more join in the paddock, each with a pad of their own (✕ /
    // A on it: no keyboard needed), or on the keyboard's right half (P). A guest picks a car and races its saved build: the
    // car is built at the green flag's grid and taken away back in the paddock. Each seat has its own
    // camera and view, controls, rumble, run round the lap, and place on the grid.
    const rumble = new Rumble(inputs)
    interface Seat {
        inputs: Inputs
        player: Player
        rumble: Rumble
        camera: FollowCamera
        combatant: Combatant
        run: LapRun | null
        /** The car on the road (P1's is the garage's; a guest's is null in the paddock). */
        readonly vehicle: VehiclePhysics | null
        readonly visual: VehicleVisual | null
        readonly voice: VoiceProfile | null
        /** The car picked: P1's in the garage, a guest's on the seats panel. */
        readonly car: VehicleId
        /** A guest's: its car on the road, and the pick it's waiting to build. */
        rig: CarRig | null
        pick: VehicleId
        travel: THREE.Vector3
        airborne: number
        view: DriveView
        /** Held on the grid, and the cruise after the flag: this seat's own controls objects. */
        hold: VehicleControls
        cool: VehicleControls
        /** Unsubscribes from the seat's run. */
        off: (() => void)[]
    }
    const newControls = (): VehicleControls => ({ accelerating: 0, steering: 0, braking: 1, boosting: 0, suspensions: ['low', 'low', 'low', 'low'] })
    const p1: Seat = {
        inputs,
        player,
        rumble,
        camera,
        combatant: me,
        run: race?.addRun(me.id, carId) ?? null,
        get vehicle() {
            return vehicle
        },
        get visual() {
            return visual
        },
        get voice() {
            return playerVoice
        },
        get car() {
            return p1.pick
        },
        rig: null,
        pick: carId,
        travel: new THREE.Vector3(),
        airborne: 0,
        view: 'iso',
        hold: newControls(),
        cool: newControls(),
        off: [],
    }
    const seats: Seat[] = [p1]
    /**
     * The paddock's bench: the builder and the car on the deck are one player's at a time. Whoever
     * touches the builder's keys takes it (`takeBench`); it's P1's again before every race, as P1's
     * car is the deck's. Its vault is the one the shop spends.
     */
    let bench: Seat = p1
    const benchIndex = () => Math.max(0, seats.indexOf(bench))
    const benchVault = () => vaultOf(career, seatRacer(benchIndex()))
    /** The glyphs of a seat's buy and sell keys: B (P1's half), , (the arrows' half), ✕ and □ (A and X) on a pad. */
    const shopKeys = (seat: Seat) => {
        const { device, source } = seat.inputs
        if (device !== 'keys') return { buy: padCap(device, 'menu', 'accept'), sell: padCap(device, 'menu', 'buy') }
        const key = source.keys === 'right' ? ',' : 'B'
        return { buy: key, sell: key }
    }
    const seatOf = (c: Combatant | null) => seats.find((seat) => seat.combatant === c)
    /** What a seat's key strip shows: its pad's buttons, or its half of the keyboard. */
    const stripOf = (seat: Seat): StripKind => {
        if (seat.inputs.device !== 'keys') return seat.inputs.device
        return seat.inputs.source.keys === 'left' ? 'keys-left' : seat.inputs.source.keys === 'right' ? 'keys-right' : 'keys'
    }
    /** Who holds a pad: their place among the seats, or −1. */
    const playerOf = (padIndex: number) => seats.findIndex((seat) => seat.inputs.padIndex === padIndex)
    const hudSeat = (seat: Seat): HudSeat => ({ combatant: seat.combatant, camera: seat.camera.camera, device: () => seat.inputs.device, strip: () => stripOf(seat), run: seat.run })
    // The fight is felt and heard from the players' views (P1's alone until someone joins)
    combat.views = [{ combatant: me, camera }]

    const hud = new Hud(app, [hudSeat(p1)], {
        combat,
        race,
        track: world?.track ?? null,
        trackName: world?.def.name ?? null,
        standings,
        backend: stage.backend,
        showStats: params.has('fps') || params.has('debug'),
    })
    // The radio's song names on the console's feed (the proving grid's on the pod's line)
    music.onLine = (line, short) => hud.radio(line, short)

    // The voices: kill callouts on the message line, shouted too; the fight's moments; the race's calls
    const announcer = new Announcer(combat)
    announcer.events.on('callout', (id, by) => {
        hud.callout(callouts[id], id === 'firstBlood' ? null : by)
        combat.sfx.say(calloutVoices[id])
    })
    const reactions = new Reactions(combat)
    reactions.events.on('moment', (id) => combat.sfx.say(id))
    raceCalls?.events.on('moment', (id) => combat.sfx.say(id))

    // ------------------------------------------------------------------ pad
    // Rumble follows the player's view shaking (shots, rockets, blasts, rams), hits taken,
    // landings and the transfer case's clunk. The message line says when a pad comes and goes. It
    // also says when the game is silent: a pad press can't start the browser's audio, only a
    // click or a key can. Each seat's pad feels its own car.
    combat.events.on('jolt', (amount, c) => seatOf(c)?.rumble.jolt(amount))
    combat.events.on('hit', (target, _by, amount) => {
        // A round (3.5) is a tap and a rocket (16) a punch. Sprayed at 15 a second, it's a steady buzz, not a roar.
        seatOf(target)?.rumble.add(Math.min(0.5, amount / 40), Math.min(0.5, 0.06 + amount / 25))
    })
    window.addEventListener('gamepadconnected', ({ gamepad }) => {
        if (gamepad.mapping !== 'standard') return hud.notice('PAD: TRY CHROME', 4)
        const silent = !combat.sfx.muted && combat.sfx.bus?.context.state !== 'running'
        hud.notice(silent ? 'CLICK FOR SOUND' : 'CONTROLLER ON', silent ? 4 : 2.4)
    })
    // A player's pad unplugged keeps its seat: pressed again, it's theirs again (core/Pads)
    window.addEventListener('gamepaddisconnected', ({ gamepad }) => {
        const owner = seats.findIndex((seat) => seat.inputs.padIndex === gamepad.index)
        if (gamepad.mapping !== 'standard') return
        hud.notice(owner > 0 ? `P${owner + 1} CONTROLLER OFF` : 'CONTROLLER OFF')
        // Out of battery mid-race: the race waits for them
        if (owner >= 0 && seats[owner].inputs.device !== 'keys') pause(seats[owner], seats.length > 1 ? `P${owner + 1} controller off` : 'Controller off')
    })
    /**
     * Turbo charges: a whoosh when one lights, the HUD's lamps flash red on an empty tank; where
     * there's no lap they trickle back. Drive-mode shifts: the transfer case's clunk (the HUD's
     * lamps read the shift from the car).
     */
    function wireCharges(seat: Seat = p1): void {
        const car = seat.vehicle
        if (!car) return
        car.chargeRegen = world ? 0 : turboCharges.regen
        car.onCharge = (lit) => {
            hud.flashCharge(lit ? 'lit' : 'empty', seats.indexOf(seat))
            if (lit) combat.sfx.turbo()
            else combat.sfx.dry()
        }
        car.onShift = (driveMode) => {
            combat.sfx.shift(driveMode === 'low')
            seat.rumble.add(0.15, 0.1)
        }
    }
    wireCharges()
    const rivals = params.get('rivals') === '0' ? null : new Rivals(physics, stage.scene, combat, world?.track ?? null, world?.def.airGravity, world?.def.deadly)
    /** A regular's shopping, down its plan (its signature kit, then the engine), as far as its vault reaches. */
    const rivalShopping = (cast: Rival['cast']) =>
        rivalShop(vaultOf(career, rivalRacer(cast.name)), cast.car, rivalPlan(cast.car, { gun: cast.gun, rockets: cast.rockets, bombs: cast.bombs, armor: cast.armor }))
    const lineup = pickRivals(carId, vehicleOrder, FIELD - 1, (params.get('rivals') ?? '').toLowerCase().split(',').filter(Boolean))
    if (!FREE) {
        for (const cast of lineup) {
            career.names[rivalRacer(cast.name)] = cast.name
            rivalShopping(cast) // a new vault spends its start money; after that, what each race paid
        }
        saveCareer(career)
    }
    /** The first picture waits for the rivals: with them come the last of the shaders, and the lights all of them are made for. */
    let gathered = false
    const joined = rivals
        ?.spawn(lineup, world ? [1, 2, 3].map((slot) => world.gridPose(slot)) : PROVING_DUMMIES, FREE ? undefined : (cast) => vaultBuild(vaultOf(career, rivalRacer(cast.name)), cast.car))
        .then(() => exposeDev())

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
    /** Quality's Auto: fewer pixels when the frame rate stays low, then a tier down, which the pod says. */
    const autoQuality = new AutoQuality((tier, stepped) => {
        stage.setQuality(tier)
        builder.refreshQuality()
        if (stepped) hud.notice(`AUTO QUALITY: ${tier.name.toUpperCase()}`, 4)
    })
    autoQuality.settle(6000) // the first frames compile the world's shaders
    const builder = new Builder(app, {
        cars: vehicleOrder.map((id) => vehicles[id]),
        track: world && mix ? { name: world.def.name, mix } : null,
        laps,
        lapId: world?.def.id ?? null,
        bestLap,
        onSelectLap: (id) => switchLap(id),
        mode: {
            current: gameMode,
            cup: { number: career.cup.number, round: career.cup.round, laps: [...cupLaps] },
            onPick: (next) => switchMode(next),
        },
        goLabel: world ? 'Race' : 'Drive',
        shop: FREE
            ? undefined
            : {
                  credits: () => benchVault().cr,
                  caption: () => `Cup ${career.cup.number} · round ${career.cup.round + 1} of ${cupLaps.length}`,
                  owns: (car, slot, id) => owns(benchVault(), car, slot, id),
                  keys: () => shopKeys(bench),
                  buy: (slot, id, change) => {
                      if (!buy(benchVault(), carId, slot, id)) return false
                      setBuild(change) // fits it, and keeps the vault
                      return true
                  },
                  sell: (slot, id) => {
                      const after = sell(benchVault(), carId, slot, id)
                      if (!after) return
                      const previous = build
                      build = after
                      applyBuild(previous)
                  },
              },
        seat: () => (seats.length > 1 ? { tag: `P${benchIndex() + 1}`, color: playerColors[benchIndex()] } : null),
        takenBy: (car) => {
            const other = seats.find((seat) => seat !== bench && seat.car === car)
            return other ? `P${seats.indexOf(other) + 1}` : null
        },
        onSelectCar: (id) => {
            if (seats.some((seat) => seat !== bench && seat.car === id)) return // another player's
            void selectCar(id)
        },
        onChange: (change) => setBuild(change),
        onGo: () => enterDrive(),
        onCategory: (category) => showBay(category),
        onPreview: (change) => {
            partsPreview = change
            void fitParts()
            previewArmor()
        },
        radio: {
            cards: () => music.cards(),
            station: () => music.station,
            short: () => music.short,
            lap: () => world?.def.name ?? music.lapLabel, // the proving grid plays Red Mesa's pick
            picks: () => music.lapPicks(),
            onPick: (station) => {
                music.pick(station)
                builder.refreshRadio()
            },
        },
        controls: {
            playerOf,
            device: () => bench.inputs.device,
            split: () => seats.some((seat) => seat.inputs.source.keys === 'right'),
        },
        quality: {
            mode: () => quality.mode,
            tier: () => quality.tier,
            frameRate: () => autoQuality.fps,
            onPick: (mode) => {
                stage.setQuality(pickQuality(mode))
                autoQuality.settle()
                builder.refreshQuality()
            },
        },
    })

    /** Whose pad is whose, and the pads no one holds. */
    const pads = new Pads({
        join: (pad) => joinWith(pad),
        // On the road there's no seat to give: say where there is one
        spare: () => seats.length < MAX_SEATS && !ceremony && hud.notice('JOIN IN PADDOCK'),
    })
    /** A pad no one holds presses ✕ / A (or Options, Create) in the paddock: a player of its own. */
    function joinWith(pad: Gamepad) {
        const seat = addSeat({ keys: 'none', pad: pad.index }, undefined, pad.id)
        if (!seat) return
        seat.inputs.takePad(pad)
        seat.rumble.add(0.6) // felt in the right hands
        saveSeats()
    }
    // ------------------------------------------------------------------ pause

    /** Options / Menu on any pad, P on the keys, or a player's pad dropping out: the race holds. */
    const pauseMenu = new PauseMenu(document.body, {
        playerOf,
        pick: (item) => {
            resume()
            if (item === 'paddock') enterGarage()
            if (item === 'restart') race ? restart() : seats.forEach(respawnSeat)
        },
    })
    function pause(seat: Seat, title = seats.length > 1 ? `P${seats.indexOf(seat) + 1} paused` : 'Paused') {
        if (mode !== 'drive' || ceremony || ticker.paused) return
        setCameraPanel(false)
        ticker.paused = true
        combat.sfx.pause(true)
        for (const { rumble } of seats) rumble.stop()
        pauseMenu.open(title, p1.pick, seat.inputs.device, seats.some(({ inputs }) => inputs.source.keys === 'right'))
    }
    function resume() {
        ticker.paused = false
        combat.sfx.pause(false)
        autoQuality.settle()
        pauseMenu.close()
    }
    // ------------------------------------------------------------------ the paddock's seats

    /** Split screen's seats on the paddock floor: who's at the screen, a guest's car, + a player. */
    const seatsPanel = new SeatsPanel(app, {
        onStep: (index, step) => seats[index] && stepGuestCar(seats[index], step),
        onLeave: (index) => seats[index] && removeSeat(seats[index]),
        onAdd: () => void addSeat({ keys: 'right', pad: null }),
    })
    // Split screen draws the world once per view: the dust's puffs turn to face each camera
    stage.onView = (view) => world?.dust?.face(view)

    /**
     * A lap picked in the garage: remember it and reload into that world's paddock behind the
     * curtain. A world isn't swapped in place: its terrain, colliders, race, rivals' line and the
     * HUD's map are all built for one lap, and a fresh page builds the next in under a second.
     * The page comes back on the lap step with the same car. A `?map=` (or `?car=`) in the address
     * follows the switch, so the address stays true; `?mode=` goes (it's back to the garage).
     */
    let switchingLap = false
    function switchLap(id: string, shop = false) {
        if (switchingLap || id === world?.def.id || !Object.hasOwn(maps, id)) return
        reloadInto(id, maps[id].name, shop ? 'tire' : 'lap')
    }

    /**
     * Free Range or Tournament, picked on the MODE step. Prices, vaults, builds and the rivals' cars
     * all follow from it, so it reloads as a lap does. Tournament goes to the lap the cup is on;
     * Free Range stays on this one.
     */
    function switchMode(next: GameMode) {
        if (switchingLap) return
        const kept = saveMode(next)
        if (next === gameMode) return builder.setCategory('lap') // already in it: on to the next step
        reloadInto(next === 'cup' ? cupLap(career) : (world?.def.id ?? firstLap.id), modeNames[next], 'mode', (url) => {
            url.searchParams.delete('free')
            if (next === 'free' && !kept) url.searchParams.set('free', '')
        })
    }

    /** Reload into lap `id`'s paddock behind the curtain (`name` on it), open on a step. */
    function reloadInto(id: string, name: string, open: SwitchStep, address?: (url: URL) => void) {
        switchingLap = true
        const url = new URL(location.href)
        try {
            localStorage.setItem(MAP_KEY, id)
            sessionStorage.setItem(SWITCH_KEY, JSON.stringify({ name, open }))
        } catch {
            url.searchParams.set('map', id) // no storage: the address carries it
        }
        if (url.searchParams.has('map')) url.searchParams.set('map', id)
        if (url.searchParams.has('car')) url.searchParams.set('car', p1.pick)
        url.searchParams.delete('mode')
        address?.(url)
        // Flags stay bare (?mute, not ?mute=)
        url.search = [...url.searchParams].map(([key, value]) => (value ? `${key}=${encodeURIComponent(value)}` : key)).join('&')
        void new Curtain(name, false).close().then(() => location.replace(url))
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
        if (!FREE) build = fit(benchVault(), carId, build) // only what the bench's vault owns goes on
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
        if (FREE) saveBuild(carId, build)
        else saveCareer(career)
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
    async function selectCar(id: VehicleId, force = false) {
        if (id === carId && !force) return
        const token = ++swapping
        const spec = vehicles[id]
        const owner = bench
        const nextBuild = carBuild(id, benchIndex())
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
        visual = new VehicleVisual(stage.scene, vehicle, { wake: true, player: true })
        livery = new Livery(body.object, id) // before setBody: the rig's knuckles leave the body tree
        visual.setBody(body.object)
        debug = createDebugPanel(vehicle) as DebugPane
        wireCharges()
        arms?.dispose()
        arms = null
        me.bind(vehicle, visual, null, livery.material)

        carId = id
        build = nextBuild
        owner.pick = id
        owner.run?.setProfile(id)
        if (owner === p1) localStorage.setItem(CAR_KEY, id)
        partsPreview = null
        applyBuild()
        carAudio.blip() // the new car's engine catches
        void mountArms()
        showBay(builder.currentCategory)
        if (owner !== p1) showSeats() // the guest's chip shows its new car
        race?.reset() // a new car is back on the grid
        if (mode === 'drive') camera.lookAlong(Math.cos(pose.yaw), -Math.sin(pose.yaw))
        if (cameraPanel.isOpen) cameraPanel.open(p1.view, carId) // in the new car's pod
        exposeDev()
    }

    // ------------------------------------------------------------------ race
    if (world && race) {
        document.body.classList.add('has-race')
        race.events.on('lights', (count, green) => world.scenery.setStartLights(count, green))
        listenRun(p1)
        // The flag: a car home keeps its place in the running order and leaves the fight for its
        // cool-down lap (rivals slow themselves; a player's throttle is capped in `controls`). The
        // winner is told to everyone else at the screen.
        race.events.on('finisher', (finisher, place) => {
            standings?.finish(finisher.id)
            const car = combat.combatants.find((c) => c.id === finisher.id)
            if (!car) return
            car.retired = true
            if (place === 1) hud.tell(`${hud.label(car).toUpperCase()} WINS`, 'info', 1.8, car)
        })
        race.events.on('results', (rows) => {
            const name = (id: number) => combat.combatants.find((c) => c.id === id)?.name ?? `#${id}`
            console.info(`[race] ${world.def.name}: ${rows.map((r) => `${r.place}. ${name(r.id)} ${r.finished ? r.time!.toFixed(2) : `~${r.projected.toFixed(1)}${r.lapsDown ? ` (+${r.lapsDown} lap)` : ''}`}`).join(' · ')}`)
            if (mode !== 'drive' || !standings) return
            // The pay: the cup's lap only (any other is practice), then the rivals shop with theirs
            const summary = tally.close(rows, standings, race.laps, racerOf)
            seats.forEach((seat, i) => (career.names[seatRacer(i)] = vehicles[seat.car].name))
            // Every player's vault before the pay, for the receipt's count-up
            const was = new Map(seats.map((_, i) => [seatRacer(i), vaultOf(career, seatRacer(i)).cr]))
            const at = { cup: career.cup.number, round: career.cup.round, practice: FREE || world.def.id !== cupLap(career) }
            const result = at.practice ? null : settleRound(career, world.def.id, summary.tallies)
            if (result) {
                for (const rival of rivals?.list ?? []) rivalShopping(rival.cast)
                saveCareer(career)
            }
            startCeremony(rows, summary, result, was, at)
        })
        // Back on the grid (a restart, a new car): everyone races again
        // The soundtrack starts from the top at the green light and stops when the grid is back
        race.events.on('state', (state) => {
            if (state === 'running') {
                music.start()
                standings?.reset() // the laps count from here, not from wherever the last race left a car
                tally.reset()
                tally.counting = true
            }
            if (state !== 'grid') return
            music.stop()
            tally.reset()
            for (const c of combat.combatants) c.retired = false
        })
    }

    // ------------------------------------------------------------------ the result: podium, prizes, vaults
    // The flag's results close the race. It pays (the cup's lap only: any other lap is practice),
    // the top three stand on the podium a little past the line (the rest park on the grid), the
    // cameras turn to it, and the slip says what everyone was paid and what your vault holds now.
    // ↵ goes on to the cup's next lap (its paddock opens on the shop), G back to this lap's.
    const tally = new RaceTally(combat)
    let podium: Podium | null = null
    if (world)
        void loadSetKit(PODIUM_URL).then((kit) => {
            const piece = kit?.get('podium')
            if (piece) podium = new Podium(physics, stage.scene, piece)
        })
    const slip = new ResultSlip(app, { onNext: () => nextFromResult(), onGarage: () => enterGarage() })
    /** While the result is up: the podium's middle (the cameras look at it). */
    let ceremony: { focus: THREE.Vector3 } | null = null
    let slipTimer = 0
    const still = newControls()
    /** Metres past the line the podium stands, its number plates toward the way the race runs. */
    const PODIUM_ALONG = 18
    /** The ↵ key's word for each lap. */
    const lapKeys: Record<string, string> = { redMesa: 'Red Mesa', mars: 'Mars', moon: 'Moon', desk: 'The Desk' }
    const racerOf = (id: number): RacerId | null => {
        const index = seats.findIndex((seat) => seat.combatant.id === id)
        if (index >= 0) return seatRacer(index)
        const rival = rivals?.list.find((r) => r.combatant.id === id)
        return rival ? rivalRacer(rival.cast.name) : null
    }
    const nameOf = (racer: RacerId | null) => (racer ? (career.names[racer] ?? racer) : '–')
    const ordinal = (n: number) => `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}`
    /** Where a combatant stands in a list of racers (the end, if it isn't in it). */
    const rank = (order: RacerId[], id: number): number => {
        const racer = racerOf(id)
        const at = racer ? order.indexOf(racer) : -1
        return at < 0 ? order.length : at
    }
    /** Where ↵ goes: the cup's next lap, or in Free Range this one again. */
    const nextLap = () => (FREE && world ? world.def.id : cupLap(career))

    function startCeremony(rows: Classified[], summary: RaceSummary, result: RoundResult | null, was: Map<RacerId, number>, at: { cup: number; round: number; practice: boolean }) {
        if (!world) return
        combat.reset() // shots in the air gone, wrecks back on their wheels
        const pose = world.track.poseAt(PODIUM_ALONG, 0, 0)
        podium?.show(pose.position, pose.yaw)
        ceremony = { focus: (podium?.focus ?? pose.position).clone() }
        // The top three onto their steps (side by side on the road without a podium); the rest on the grid.
        // After the cup's last round the steps are the cup's, as the slip's table is.
        const cupOrder = result?.cupPayouts.length ? result.table.map((line) => line.racer) : null
        const order = cupOrder ? [...rows].sort((a, b) => rank(cupOrder, a.id) - rank(cupOrder, b.id)) : rows
        order.forEach((row, index) => {
            const c = combat.combatants.find((x) => x.id === row.id)
            if (!c) return
            const place = index + 1
            const target =
                place <= 3 ? (podium?.stepPose(place) ?? world.track.poseAt(PODIUM_ALONG, [0, -4.2, 4.2][place - 1])) : world.gridPose(Math.min(place - 1, 7))
            const seat = seatOf(c)
            if (seat) seat.vehicle?.moveTo(target.position, target.yaw)
            else rivals?.find(c)?.place(target, world.track)
        })
        // One view, in front of the podium looking back at it (and the arch behind it)
        updateViews()
        const facing = Math.atan2(Math.cos(pose.yaw), -Math.sin(pose.yaw))
        for (const seat of seats) {
            const cam = seat.camera
            cam.setRoad(null)
            cam.showroom = { heading: facing + 0.3, swayRange: 0.2 }
            cam.theta = facing + 0.45
            cam.phi = Math.PI * 0.44
            cam.radius = 23
            cam.lookHeight = 0.9
        }
        stage.setTilt(false)
        stage.setViewDistance(0)
        // The podium in the scene above the slip, left of the keys
        stage.setFraming(-0.12, 0.3)
        hud.setVisible(false)
        setCameraPanel(false)
        const data = slipData(rows, summary, result, was, at)
        clearTimeout(slipTimer)
        slipTimer = window.setTimeout(() => ceremony && slip.show(data), 900)
    }

    /** Off the podium (the grid, the paddock, the next lap). */
    function endCeremony() {
        clearTimeout(slipTimer)
        if (!ceremony) return
        ceremony = null
        podium?.hide()
        slip.hide()
        stage.setFraming(0, 0)
        for (const seat of seats) {
            seat.camera.showroom = null
            seat.camera.lookHeight = 0
        }
        updateViews()
    }

    function nextFromResult() {
        if (!ceremony || !world) return
        const next = nextLap()
        if (next === world.def.id) return enterDrive() // nowhere else to go: this lap again
        switchLap(next, true)
    }

    /** The slip's words and numbers, from the race's results, its tallies and what was paid. */
    function slipData(rows: Classified[], summary: RaceSummary, result: RoundResult | null, was: Map<RacerId, number>, at: { cup: number; round: number; practice: boolean }): SlipData {
        const lapName = world!.def.name
        const final = !!result?.cupPayouts.length
        const words = new Map(payouts(summary.tallies).map((p) => [p.racer, prizeWords(p, !!result)]))
        const paid = new Map(result?.payouts.map((p) => [p.racer, p]) ?? [])
        const leader = rows[0]
        const gap = (row: Classified) =>
            row.time !== null && leader?.time !== null && leader?.time !== undefined
                ? row === leader
                    ? formatTime(row.time, 2)
                    : `+${(row.time - leader.time).toFixed(2)}`
                : row.lapsDown > 0
                  ? `+${row.lapsDown} ${row.lapsDown > 1 ? 'laps' : 'lap'}` // the projection is a guess this far back
                  : `~+${(row.projected - (leader?.time ?? 0)).toFixed(1)}`
        const seatNumber = (racer: RacerId | null) => (racer && /^p\d$/.test(racer) ? Number(racer.slice(1)) : null)
        // The hero is your place; with more than one at the screen, the best placed player's (on the
        // final, in the cup's table), and the corner under it is theirs too
        const players = seats.map((_, i) => seatRacer(i))
        const together = players.length > 1
        const order = final && result ? result.table.map((line) => line.racer) : rows.map((row) => racerOf(row.id))
        const heroRacer = together ? (order.find((racer): racer is RacerId => racer !== null && players.includes(racer)) ?? players[0]) : players[0]
        const heroAt = order.indexOf(heroRacer)
        const hero = ordinal(heroAt >= 0 ? heroAt + 1 : rows.length).toUpperCase()
        const heroSeat = seats[players.indexOf(heroRacer)] ?? p1
        const best = Math.min(...(summary.laps.get(heroSeat.combatant.id) ?? []))
        let slipRows: SlipRow[]
        let kicker = FREE ? `${lapName} · ${modeNames.free}` : at.practice ? `${lapName} · practice` : `${lapName} · Cup ${at.cup} · round ${at.round + 1} of ${cupLaps.length}`
        let axis = FREE ? 'What they did' : at.practice ? 'What they did · nothing paid' : 'Purse by place + bonuses'
        let corner = { label: 'Best lap', value: Number.isFinite(best) ? formatTime(best, 2) : '–' }
        if (final && result) {
            // The cup's final: its table, places by round, points and the cup bonus
            const bonus = new Map(result.cupPayouts.map((p) => [p.racer, p.total]))
            slipRows = result.table.map((line, i) => ({
                place: i + 1,
                name: nameOf(line.racer),
                seat: seatNumber(line.racer),
                time: line.places.join(' · '),
                prizes: [`${line.points} pts`, ...(bonus.has(line.racer) ? ['Cup bonus'] : [])],
                total: bonus.get(line.racer) ?? null,
            }))
            kicker = `Cup ${at.cup} · final · ${cupLaps.map((id) => lapKeys[id] ?? id).join(', ')}`
            axis = 'Places by round · cup points · bonus'
            const trophies = vaultOf(career, heroRacer).trophies
            corner = { label: 'Trophies · 1st · 2nd · 3rd', value: [1, 2, 3].map((place) => trophies.filter((t) => t.place === place).length).join(' · ') }
        } else
            slipRows = rows.map((row) => {
                const racer = racerOf(row.id)
                return {
                    place: row.place,
                    name: nameOf(racer),
                    seat: seatNumber(racer),
                    time: gap(row),
                    prizes: (racer && words.get(racer)) || [],
                    total: racer ? (paid.get(racer)?.total ?? null) : null,
                    projected: !row.finished,
                }
            })
        /** Where a player stands in the cup: its points and place, or its trophy on the final. */
        const standing = (racer: RacerId) => {
            const cupPrize = result?.cupPayouts.find((p) => p.racer === racer)
            if (cupPrize) return `Trophy · Cup ${at.cup} · ${ordinal(cupPrize.place)}`
            const line = result?.table.findIndex((l) => l.racer === racer) ?? -1
            return `Cup pts ${result?.table[line]?.points ?? 0} · ${line === 0 ? 'leads' : ordinal(line + 1)}`
        }
        // Alone: your vault, prize by prize. Together: every player's vault, what it was and is.
        let receipt: SlipData['receipt'] = null
        let vaults: SlipData['vaults']
        let note: string | undefined
        const me = players[0]
        const myPay = paid.get(me)
        if (result && together) {
            vaults = players.map((racer, i) => ({
                seat: i + 1,
                name: nameOf(racer),
                paid: (paid.get(racer)?.total ?? 0) + (result.cupPayouts.find((p) => p.racer === racer)?.total ?? 0),
                was: was.get(racer) ?? 0,
                now: vaultOf(career, racer).cr,
                foot: standing(racer),
            }))
        } else if (result && myPay) {
            const lines: [string, number][] = myPay.prizes.map((prize) => [prizeLine(prize.id, prize.count, myPay.place), prize.amount])
            const cupPrize = result.cupPayouts.find((p) => p.racer === me)
            if (cupPrize) lines.push([`Cup bonus · ${ordinal(cupPrize.place)}`, cupPrize.total])
            receipt = { title: 'Your vault', lines: lines.slice(-4), was: was.get(me) ?? 0, now: vaultOf(career, me).cr, foot: standing(me) }
        } else if (FREE) note = 'Free Range: change the setup and run it again.'
        else note = `Practice: the cup races ${maps[cupLap(career)]?.name ?? cupLap(career)} next. Nothing is paid here.`
        const next = nextLap()
        return {
            kicker,
            hero,
            heroSeat: together ? players.indexOf(heroRacer) + 1 : null,
            rows: slipRows,
            axis,
            receipt,
            vaults,
            note,
            corner,
            keys: p1.inputs.device === 'keys' ? { device: 'keys', garage: 'G', next: '↵' } : { device: p1.inputs.device, garage: padCap(p1.inputs.device, 'menu', 'back'), next: padCap(p1.inputs.device, 'menu', 'accept') },
            next: final ? `Cup ${career.cup.number}` : FREE ? 'Run it again' : (lapKeys[next] ?? next),
            skin: skinVars(p1.pick),
        }
    }
    /** A racer's prizes in words, for the ladder (the purse goes without saying, but a paid round with nothing else says "Purse only"). */
    function prizeWords(payout: Payout, paid: boolean): string[] {
        const out = payout.prizes.flatMap((prize) => {
            if (prize.id === 'wreck') return [prize.count > 1 ? `Wreck ×${prize.count}` : 'Wreck']
            if (prize.id === 'fastestLap') return ['Fast lap']
            if (prize.id === 'purse' || prize.id === 'cup') return []
            return [prizeLabels[prize.id]]
        })
        return out.length || !paid ? out : ['Purse only']
    }
    /** A prize on the receipt. */
    function prizeLine(id: Payout['prizes'][number]['id'], count: number, place: number): string {
        if (id === 'purse') return `Purse · ${ordinal(place)}`
        if (id === 'wreck') return count > 1 ? `Wrecks ×${count}` : 'Wreck'
        return prizeLabels[id]
    }

    type Pose = { position: THREE.Vector3; yaw: number }
    const placeSeat = (seat: Seat, pose: Pose) => {
        seat.vehicle?.moveTo(pose.position, pose.yaw)
        if (mode === 'drive') seat.camera.lookAlong(Math.cos(pose.yaw), -Math.sin(pose.yaw))
    }
    const place = (pose: Pose) => placeSeat(p1, pose)
    /** A pose on the lap, lifted clear of whatever ground is really there (crests stand above the road line). */
    const lapPose = (distance: number) => {
        const pose = world!.track.poseAt(distance)
        physics.clearOfGround(pose.position)
        return pose
    }
    /** A seat's start: its grid slot on a lap (seat order, from pole), or beside P1 on the proving grid. */
    const startPose = (seat: Seat): Pose => {
        const index = Math.max(0, seats.indexOf(seat))
        if (world) return world.gridPose(index)
        return { position: PROVING_SPAWN.position.clone().add(new THREE.Vector3((index % 2 ? 1 : -1) * Math.ceil(index / 2) * 4.5, 0, 0)), yaw: PROVING_SPAWN.yaw }
    }
    const respawnSeat = (seat: Seat) => {
        if (mode === 'garage') return seat === p1 && place(garagePose())
        if (world && race && seat.run) placeSeat(seat, race.holding ? startPose(seat) : lapPose(seat.run.respawnDistance()))
        else placeSeat(seat, startPose(seat))
    }
    const respawn = () => respawnSeat(p1)
    /** Everyone back to the start, whole: the lap, the rivals, the fight. */
    const restart = () => {
        for (const seat of seats) {
            seat.vehicle?.resetCharges()
            seat.vehicle?.setMode('high', true)
        }
        combat.reset()
        announcer.reset()
        reactions.reset()
        rivals?.reset()
        standings?.reset()
        if (world && race) {
            race.reset()
            world.track.marks?.clear(stage.renderer)
            world.dust?.clear()
            world.desk?.loose?.reset()
        }
        for (const seat of seats) placeSeat(seat, startPose(seat))
    }
    /** After a wreck: back on the road where it happened (the run's respawn point on a lap). */
    combat.respawner = (c) => {
        const seat = seatOf(c)
        if (!seat) return rivals?.respawn(c)
        const car = seat.vehicle
        if (world && race && seat.run) return placeSeat(seat, lapPose(seat.run.respawnDistance()))
        if (car) placeSeat(seat, { position: car.position.clone().setY(car.position.y + 1), yaw: Math.atan2(-car.forward.z, car.forward.x) })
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

    /** The paddock: car on the deck, showroom camera, builder open. Guests' cars leave the road. */
    function enterGarage() {
        endCeremony()
        mode = 'garage'
        music.stop()
        autoQuality.settle() // a new view: new shaders compiling for a moment
        for (const seat of seats) if (seat !== p1) unrig(seat)
        updateViews()
        seatsPanel.setVisible(true)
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
        setCameraPanel(false)
        camera.setRoad(null)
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
    p1.view = driveView
    /**
     * The isometric view looks along a fixed compass diagonal: 45° round from straight behind the
     * start, so the opening run goes diagonally up the screen and the camera never turns after.
     */
    const isoAzimuth = () => {
        const yaw = drivePose().yaw
        return Math.atan2(-Math.cos(yaw), Math.sin(yaw)) - Math.PI / 4
    }
    /** Both road views' settings (cameraViews.ts): every seat in a view shares them, and the panel sets them. */
    const cameraViews = loadViews()
    /**
     * A seat's road camera (P1's by default): chase cuts straight in, the iso view swings round to its
     * angle. On the proving grid the chase view holds its start bearing (no lap to follow round).
     */
    function applyDriveView(seat: Seat = p1) {
        seat.camera.setRoad({ kind: seat.view, view: cameraViews[seat.view], azimuth: isoAzimuth(), follow: !!world }, seat.view === 'chase')
        fitViewDistance()
        stage.setTilt(p1.view === 'iso')
    }
    /** The fog and shadows suit the farthest view on screen. */
    function fitViewDistance() {
        const far = Math.max(...seats.map((seat) => cameraViews[seat.view].distance))
        stage.setViewDistance(Math.max(0, far - TUNED_DISTANCE))
    }
    /** C, a click of the pad's right stick: this seat's camera, iso ↔ chase. P1's pick is remembered. */
    function toggleView(seat: Seat) {
        seat.view = seat.view === 'iso' ? 'chase' : 'iso'
        if (seat === p1) {
            driveView = seat.view
            localStorage.setItem(VIEW_KEY, driveView)
            if (cameraPanel.isOpen) cameraPanel.show(driveView)
        }
        // Chase starts out behind the car, wherever it's pointing
        const car = seat.vehicle
        if (car) seat.camera.lookAlong(car.forward.x, car.forward.z)
        applyDriveView(seat)
    }

    // ------------------------------------------------------------------ camera panel

    /** A road view's settings changed (the panel, a drag in it, the wheel): remember them, and show them. */
    const viewsChanged = () => {
        saveViews(cameraViews)
        if (mode === 'drive') fitViewDistance()
        if (cameraPanel.isOpen) cameraPanel.show(p1.view)
    }
    /** Esc on the road: P1 sets the view by orbiting it. The race doesn't stop, and the car still drives. */
    const cameraPanel = new CameraPanel(document.body, cameraViews, {
        change: viewsChanged,
        pick: (kind) => p1.view !== kind && toggleView(p1),
        close: () => setCameraPanel(false),
    })
    camera.onChange = viewsChanged
    function setCameraPanel(open: boolean) {
        open &&= mode === 'drive'
        camera.editing = open
        if (open) cameraPanel.open(p1.view, carId)
        else cameraPanel.close()
    }

    // ------------------------------------------------------------------ split screen

    /** Each split-screen view: a seat's camera in its rectangle of the screen (refreshed every frame). */
    let views: StageView[] = []
    function updateViews() {
        autoQuality.settle() // more views or fewer: a new load, and new shaders for a moment
        const split = mode === 'drive' && seats.length > 1 && !ceremony
        views = split ? seats.map((seat) => ({ camera: seat.camera.camera, rect: { x: 0, y: 0, w: 1, h: 1 }, focus: seat.camera.focusPoint, reach: seat.camera.reach, tilt: seat.view === 'iso' })) : []
        refreshViews()
        stage.setViews(split ? views : null)
        if (!split) for (const seat of seats) seat.camera.lens = 1
    }
    /**
     * The views follow the HUD's layout (a resize moves them). The isometric lens closes with the
     * view's height, so the road keeps its size on screen (a little wider: there's less of it ahead).
     */
    function refreshViews() {
        const rects = hud.views
        views.forEach((view, i) => {
            const seat = seats[i]
            const rect = rects[i]
            if (!seat || !rect) return
            view.rect = rect
            view.tilt = seat.view === 'iso'
            seat.camera.lens = seat.view === 'iso' ? Math.min(1, (rect.h / window.innerHeight) * 1.3) : 1
        })
    }

    /** A seat's run round the lap: a lap closed at the line fills its turbo back up, and the next lap may be called. */
    function listenRun(seat: Seat) {
        const run = seat.run
        if (!run) return
        seat.off.push(
            run.events.on('lap', () => {
                seat.vehicle?.refillCharges()
                hud.flashCharge('refill', seats.indexOf(seat))
                raceCalls?.lap(run.records.length)
            }),
        )
    }

    /** A car of the line-up after `from` that no other seat is driving (the line-up wraps round). */
    function nextCar(from: VehicleId, step: number, seat: Seat | null): VehicleId {
        const taken = new Set(seats.filter((other) => other !== seat).map((other) => other.car))
        const start = vehicleOrder.indexOf(from)
        for (let k = 1; k <= vehicleOrder.length; k++) {
            const car = vehicleOrder[(start + k * step + vehicleOrder.length * k) % vehicleOrder.length]
            if (!taken.has(car)) return car
        }
        return from
    }

    /**
     * A player joins in the paddock: with a pad of their own (`pad`), or on the keyboard's right half
     * (P1 moves to the left half). Their car is the next one in the line-up no one has picked.
     */
    function addSeat(source: InputSource, car?: VehicleId, pad: string | null = null): Seat | null {
        if (seats.length >= MAX_SEATS) return null
        const seatInputs = new Inputs(source)
        const view = new THREE.PerspectiveCamera(40, 1, 0.1, world ? 1400 : 400)
        if (source.keys === 'none') seatInputs.padId = pad
        const index = seats.length
        const combatant = new Combatant(`P${index + 1}`, car ?? nextCar(seats[seats.length - 1].car, 1, null), true, playerColors[index])
        const seat: Seat = {
            inputs: seatInputs,
            player: new Player(seatInputs),
            rumble: new Rumble(seatInputs),
            camera: new FollowCamera(view, null),
            combatant,
            run: race?.addRun(combatant.id, combatant.car) ?? null,
            vehicle: null,
            visual: null,
            voice: null,
            car: combatant.car,
            rig: null,
            pick: combatant.car,
            travel: new THREE.Vector3(),
            airborne: 0,
            view: driveView,
            hold: newControls(),
            cool: newControls(),
            off: [],
        }
        // A guest's car is whatever it has picked, and its rig's while on the road
        Object.defineProperties(seat, {
            vehicle: { get: () => seat.rig?.vehicle ?? null },
            visual: { get: () => seat.rig?.visual ?? null },
            voice: { get: () => seat.rig?.voice ?? null },
            car: { get: () => seat.pick },
        })
        seats.push(seat)
        listenRun(seat)
        listenGuest(seat)
        updateSeats()
        if (mode === 'drive') {
            updateViews()
            void rigGuests()
        }
        return seat
    }

    /** A player leaves (from the paddock): their pad is spare again, the keyboard whole. */
    function removeSeat(seat: Seat) {
        if (seat === p1) return
        if (!FREE) {
            leaveSeat(career, seats.indexOf(seat), seats.length) // the seats behind move up with their vaults
            saveCareer(career)
        }
        if (bench === seat) void seatBench(p1)
        unrig(seat)
        seat.off.forEach((off) => off())
        seat.rumble.stop()
        seat.inputs.setSource({ keys: 'none', pad: null })
        if (seat.run) race?.removeRun(seat.run)
        standings?.forget(seat.combatant.id)
        seats.splice(seats.indexOf(seat), 1)
        updateSeats()
        if (mode === 'drive') updateViews()
    }

    /** The seats changed: names and colours by seat, the keyboard's split, the HUD, the field. */
    function updateSeats() {
        seats.forEach((seat, i) => {
            if (seat === p1) return
            seat.combatant.name = `P${i + 1}`
            seat.combatant.color = playerColors[i]
        })
        me.name = seats.length > 1 ? 'P1' : 'You'
        const split = seats.some((seat) => seat.inputs.source.keys === 'right')
        if (p1.inputs.source.keys !== (split ? 'left' : 'all')) p1.inputs.setSource({ keys: split ? 'left' : 'all', pad: 'free' })
        hud.setSeats(seats.map(hudSeat))
        combat.views = seats.map((seat) => ({ combatant: seat.combatant, camera: seat.camera }))
        const homes = world ? Array.from({ length: FIELD }, (_, slot) => world.gridPose(slot)).slice(seats.length) : PROVING_DUMMIES
        rivals?.field(Math.max(0, FIELD - seats.length), homes)
        showSeats()
        saveSeats()
        exposeDev()
    }

    /** The paddock's seats panel: who's in, in what, with what (a pad picked up shows next frame). */
    const showSeats = () =>
        seatsPanel.update(
            seats.map((seat, i) => ({
                car: seat.car,
                source: seat.inputs.source,
                device: seat.inputs.device,
                pad: seat.inputs.pad ? padName(seat.inputs.pad, seat.inputs.device) : null,
                lost: seat.inputs.padLost,
                bench: seats.length > 1 && seat === bench,
                credits: FREE ? null : vaultOf(career, seatRacer(i)).cr,
            })),
            pads.spare.length ? padStyle(pads.spare[0]) : null,
        )

    /** A guest's pick changes (its pad's ← →, the panel's arrows): a car no one else has. */
    function stepGuestCar(seat: Seat, step: number) {
        if (seat === p1 || mode !== 'garage') return
        if (seat === bench) return void selectCar(nextCar(seat.pick, step, seat)) // on the deck too
        seat.pick = nextCar(seat.pick, step, seat)
        seat.run?.setProfile(seat.pick)
        updateSeats()
    }

    /**
     * A player touches the builder's keys: the bench is theirs. Their car comes onto the deck with
     * their build, and the builder spends their vault. True when it changed hands (that press only
     * takes the bench). Until their car is on the deck the builder's keys wait (`benchBusy`).
     */
    let benchBusy = false
    function takeBench(seat: Seat): boolean {
        if (bench === seat || mode !== 'garage' || !seats.includes(seat)) return false
        void seatBench(seat)
        return true
    }
    /** The bench to `seat`: its car onto the deck. The last swap asked for clears `benchBusy`. */
    function seatBench(seat: Seat): Promise<void> {
        bench = seat
        benchBusy = true
        showSeats()
        return selectCar(seat.car, true).finally(() => {
            if (bench === seat) benchBusy = false
        })
    }

    /** Guests' cars onto the grid (built from their picks' saved builds); the race waits for them. */
    let rigging = 0
    async function rigGuests() {
        const token = ++rigging
        await Promise.all(
            seats.map(async (seat) => {
                if (seat === p1 || seat.rig?.car === seat.pick) return
                unrig(seat)
                const rig = await rigCar(physics, stage.scene, seat.combatant, seat.pick, carBuild(seat.pick, seats.indexOf(seat)), startPose(seat))
                if (token !== rigging || mode !== 'drive' || !seats.includes(seat) || seat.rig) return rig.dispose()
                seat.rig = rig
                combat.add(seat.combatant)
                wireCharges(seat)
                placeSeat(seat, startPose(seat))
            }),
        )
        exposeDev()
    }
    /** A guest's car off the road (back in the paddock, or leaving). */
    function unrig(seat: Seat) {
        if (!seat.rig) return
        combat.remove(seat.combatant)
        seat.rig.dispose()
        seat.rig = null
    }
    /** Every seat's car is on the road: the lights can start. */
    const seatsReady = () => seats.every((seat) => seat.vehicle)

    /** Guests are kept for this tab across a lap switch's reload. */
    function saveSeats() {
        try {
            const guests: GuestSave[] = seats.filter((seat) => seat !== p1).map((seat) => ({ car: seat.pick, source: seat.inputs.source, pad: seat.inputs.padId }))
            if (guests.length) sessionStorage.setItem(SEATS_KEY, JSON.stringify(guests))
            else sessionStorage.removeItem(SEATS_KEY)
            const { padIndex, padId } = p1.inputs
            if (padIndex !== null) sessionStorage.setItem(PAD_KEY, JSON.stringify([padIndex, padId]))
            else sessionStorage.removeItem(PAD_KEY)
        } catch {
            // no storage: a reload starts alone
        }
    }
    function restoreSeats() {
        let guests: GuestSave[] = []
        try {
            guests = JSON.parse(sessionStorage.getItem(SEATS_KEY) ?? '[]') as GuestSave[]
            const [index, id] = JSON.parse(sessionStorage.getItem(PAD_KEY) ?? '[]') as [number?, (string | null)?]
            if (typeof index === 'number') [p1.inputs.padIndex, p1.inputs.padId] = [index, id ?? null]
        } catch {
            guests = []
        }
        // ?players=N: P2 on the keyboard's right half, P3 and P4 on the first two pads
        const asked = Number(params.get('players') ?? 0)
        if (!guests.length && asked > 1) {
            const sources: InputSource[] = [{ keys: 'right', pad: null }, { keys: 'none', pad: 0 }, { keys: 'none', pad: 1 }]
            guests = sources.slice(0, Math.min(MAX_SEATS, asked) - 1).map((source) => ({ car: nextCar(seats[seats.length - 1].car, 1, null), source }))
        }
        for (const guest of guests) {
            if (!guest || !(guest.car in vehicles) || !guest.source) continue
            const taken = seats.some((seat) => seat.car === guest.car)
            addSeat(guest.source, taken ? undefined : guest.car, guest.pad)
        }
    }

    /** Out of the tent: onto the grid (a lap) or the proving start tile. Guests' cars join it. */
    function enterDrive() {
        if (bench !== p1) {
            // P1's car back on the deck (it's the one that races), then out
            void seatBench(p1).then(() => bench === p1 && carId === p1.pick && enterDrive())
            return
        }
        endCeremony()
        mode = 'drive'
        if (!FREE && savedMode() === null) saveMode('cup') // raced on as it stood: that's the pick
        if (seats.length > 1) saveSeats() // the pads as they are now
        autoQuality.settle()
        camera.showroom = null
        camera.lookHeight = 0
        for (const seat of seats) applyDriveView(seat)
        stage.setFraming(0, 0)
        document.body.classList.remove('is-garage')
        builder.setVisible(false)
        seatsPanel.setVisible(false)
        hud.setVisible(true)
        updateViews()
        void rigGuests()
        showBay(builder.currentCategory) // closes up
        showYaw = 0
        spin = { from: 0, to: 0, t: 1 }
        if (world && race) restart()
        else {
            music.start() // no lights on the proving grid: the music starts as you drive out
            for (const seat of seats) {
                seat.vehicle?.setMode('high', true)
                placeSeat(seat, startPose(seat))
            }
        }
    }

    void mountArms()
    if (lapSwitch) builder.setCategory(lapSwitch.open) // back from a switch: on its step (from a result: the shop)
    else if (!FREE && savedMode() === null) builder.setCategory('mode') // the first visit starts by picking one
    restoreSeats()
    updateSeats()
    if (mode === 'garage') enterGarage()
    else enterDrive()

    /**
     * ← → in the garage. On the mode and lap steps each one reloads the page, so after a switch they wait for
     * the curtain and half a second more: a key or stick still held from the last pick would
     * otherwise chain one reload into the next.
     */
    let lapStepsFrom = curtain ? Infinity : 0
    const stepCard = (step: number) => {
        if ((builder.currentCategory === 'lap' || builder.currentCategory === 'mode') && performance.now() < lapStepsFrom) return
        builder.stepCard(step)
    }

    /** Throttle or Enter on the grid starts the lights, once every seat's car is on it. */
    const arm = () => {
        if (race?.state === 'grid' && seatsReady()) race.arm()
    }

    // ------------------------------------------------------------------ buttons

    /**
     * Create / View on P1's own pad: with one pad and a keyboard, the pad's player goes to a seat of
     * their own and P1 stays on the keys.
     */
    const splitPad = () => {
        const { pad } = p1.inputs
        if (!pad || pads.spare.length || seats.length >= MAX_SEATS) return
        p1.inputs.dropPad()
        joinWith(pad)
    }

    /** Everyone's buttons while it's paused, keys and pads alike. */
    const pauseAction = (seat: Seat, name: ActionName) => {
        const steps: Partial<Record<ActionName, NavDirection>> = { forward: 'up', backward: 'down', left: 'left', right: 'right' }
        const step = steps[name]
        if (step) pauseMenu.step(step, seat.inputs.device)
        else if (name === 'accept') pauseMenu.accept()
        else if (name === 'restart') seat.inputs.device === 'keys' ? pauseMenu.accept() : resume() // ↵ picks; Options closes what it opened
        else if (name === 'back' || name === 'settings') pauseMenu.back()
        else if (name === 'players') resume()
    }

    inputs.events.on('action', (name, state) => {
        if (!state.active) return
        if (ticker.paused) return pauseAction(p1, name)
        // The result's up: ↵ / ✕ on, G / ○ the paddock; the car stays parked (sound keys still work)
        if (ceremony && !['mute', 'voices', 'music', 'time'].includes(name)) return seatAction(p1, name)
        if (trying(name)) return
        // In the paddock P1's car keys are the bench's: the first press takes it back
        const benchKeys: ActionName[] = ['nextVehicle', 'nextTire', 'previousTire', 'buy', 'left', 'right', 'forward', 'backward', 'accept', 'previousStep', 'nextStep']
        if (mode === 'garage' && benchKeys.includes(name) && (takeBench(p1) || benchBusy)) return
        if (name === 'nextVehicle') return void selectCar(nextCar(carId, 1, p1))
        if (name === 'nextTire' || name === 'previousTire') {
            // T / [ ]: the next tyre you own (all of them in Free Range)
            const mine = tireOrder.filter((id) => owns(benchVault(), carId, 'tire', id))
            const step = name === 'nextTire' ? 1 : -1
            return setBuild({ tire: mine[(mine.indexOf(build.tire) + step + mine.length) % mine.length] })
        }
        if (name === 'respawn') return respawn()
        if (name === 'mute') return hud.notice(combat.sfx.toggleMute() ? 'SOUND OFF' : 'SOUND ON')
        if (name === 'voices') return hud.notice(combat.sfx.toggleVoices() ? 'VOICES ON' : 'VOICES OFF')
        if (name === 'music') {
            music.seek() // Y: the next station, on the road or in the paddock
            return builder.refreshRadio()
        }
        if (name === 'settings') return setCameraPanel(!cameraPanel.isOpen)
        if (name === 'time') return void hud.notice(stage.cycle ? stage.cycle.nextMode() : TIME ? 'TIME: FIXED HERE' : 'TIME: OFF')
        if (name === 'jump') return vehicle.upsideDownRatio > 0.3 ? vehicle.unflip() : void vehicle.jump()

        if (mode === 'garage') {
            // P: a second driver on the keyboard's right half, or the keyboard whole again
            if (name === 'players') {
                const keyboard = seats.find((seat) => seat.inputs.source.keys === 'right')
                if (keyboard) removeSeat(keyboard)
                else addSeat({ keys: 'right', pad: null })
                return
            }
            if (name === 'garage') return enterDrive()
            if (name === 'seat') return splitPad()
            // ○ / B: let go of what you've stopped on, else a step back
            if (name === 'back') return void (bench === p1 && !benchBusy && (builder.cancel() || builder.stepFlow(-1)))
            return benchAction(name)
        }
        if (name === 'players') return pause(p1)
        seatAction(p1, name)
    })

    /**
     * The paddock's Controls screen is for trying the buttons: they light up and do nothing else, but
     * for ○ / B, which leaves it (and Options and ↵, which go racing). True when the press was that.
     */
    function trying(name: ActionName): boolean {
        if (mode !== 'garage' || builder.currentCategory !== 'controls') return false
        if (name === 'back') builder.leaveSettings()
        return ['accept', 'back', 'buy', 'previousStep', 'nextStep', 'seat', 'jump'].includes(name)
    }

    /** The builder's buttons, for whoever's at the bench: P1's keys and pad, a guest's too. */
    function benchAction(name: ActionName) {
        if (name === 'left') stepCard(-1)
        if (name === 'right') stepCard(1)
        if (name === 'forward') builder.stepCategory(-1)
        if (name === 'backward') builder.stepCategory(1)
        if (name === 'previousStep') builder.stepFlow(-1)
        if (name === 'nextStep') builder.stepFlow(1)
        if (name === 'buy') builder.trade()
        if (name === 'accept') builder.confirm()
        if (name === 'restart') enterDrive() // ↵ / Options: off to the race, from anywhere
    }

    /** A pad's stick or d-pad steps the menus as the arrows do (it repeats while held). */
    const menuStep = (seat: Seat, direction: NavDirection) => {
        if (ticker.paused) return pauseMenu.step(direction, seat.inputs.device)
        if (mode !== 'garage' || takeBench(seat) || benchBusy) return
        if (direction === 'left' || direction === 'right') stepCard(direction === 'left' ? -1 : 1)
        else builder.stepCategory(direction === 'up' ? -1 : 1)
    }
    inputs.events.on('nav', (direction) => menuStep(p1, direction))

    /** On the road, any seat's own buttons: its car, its camera, the pause; and the result's two keys. */
    function seatAction(seat: Seat, name: ActionName) {
        if (ceremony) {
            if (name === 'restart' || name === 'accept') nextFromResult()
            else if (name === 'garage' || name === 'back') enterGarage()
            return
        }
        const car = seat.vehicle
        if (name === 'garage') return enterGarage()
        if (name === 'pause') return pause(seat)
        if (name === 'restart') return race?.state === 'grid' ? arm() : restart()
        if (name === 'forward' && race?.state === 'grid') return arm()
        if (name === 'camera') return toggleView(seat)
        if (!car) return
        if (name === 'driveMode') car.toggleMode()
        if (name === 'respawn' && seat !== p1) respawnSeat(seat)
        if (name === 'jump' && seat !== p1) return car.upsideDownRatio > 0.3 ? car.unflip() : void car.jump()
    }

    /**
     * A guest's buttons. In the paddock they work the builder as P1's do: the first press takes the
     * bench (their car onto the deck, their vault in the shop). ○ / B hands the bench back, and from
     * off the bench it leaves, as Create / View does. On the road: as P1's.
     */
    function listenGuest(seat: Seat) {
        const leave = () => {
            removeSeat(seat)
            hud.notice('PLAYER LEFT')
        }
        seat.off.push(
            seat.inputs.events.on('action', (name, state) => {
                if (!state.active || !seats.includes(seat)) return
                if (ticker.paused) return pauseAction(seat, name)
                if (mode !== 'garage') return seatAction(seat, name)
                if (trying(name)) return
                if (name === 'seat') return leave()
                if (name === 'back') {
                    if (bench !== seat) return leave()
                    return void (benchBusy || builder.cancel() || seatBench(p1))
                }
                if (name === 'restart') return enterDrive()
                const benchKeys: ActionName[] = ['left', 'right', 'forward', 'backward', 'buy', 'accept', 'previousStep', 'nextStep']
                if (!benchKeys.includes(name) || takeBench(seat) || benchBusy) return
                benchAction(name)
            }),
            seat.inputs.events.on('nav', (direction) => menuStep(seat, direction)),
        )
    }

    // Held on the grid until the lights go green (brake on, clutch in: steering and revs free), and
    // parked in the tent.
    const parked: VehicleControls = { accelerating: 0, steering: 0, braking: 1, boosting: 0, suspensions: ['low', 'low', 'low', 'low'] }
    /** A seat's controls this frame: its driver's, held on the grid, or a cruise after its flag. */
    const controls = (seat: Seat = p1): VehicleControls => {
        if (ceremony) return still // parked on the podium (or the grid) while the result is up
        const pressed = seat.player.controls
        if (mode === 'garage') {
            parked.suspensions = pressed.suspensions // hydraulics still work: show off the shocks
            return parked
        }
        const car = seat.vehicle
        if (seat.run?.done && car) {
            // After the flag: it still drives, at a cruise and without turbo (out of the way of the race)
            const cool = seat.cool
            Object.assign(cool, pressed)
            cool.boosting = 0
            // ...but not on a jump's run-up: a cruise is too slow to clear the gap
            const hit = world?.track.nearest(car.position.x, car.position.z, 40)
            const runUp = hit ? world!.track.nearGap(world!.track.samples[hit.index].distance) : false
            if (!runUp && car.speed > COOL_DOWN_SPEED && cool.accelerating > 0) cool.accelerating = 0
            return cool
        }
        if (!race?.holding) return pressed
        const hold = seat.hold
        hold.clutch = true
        hold.braking = 1
        hold.steering = pressed.steering
        hold.accelerating = Math.max(0, pressed.accelerating)
        hold.suspensions = pressed.suspensions
        return hold
    }
    /** Seats with a car on the road. */
    const driving = () => seats.filter((seat) => seat.vehicle) as (Seat & { vehicle: VehiclePhysics; visual: VehicleVisual })[]

    /** What the bench's player was holding: the shop's glyphs and the dock follow it. */
    let benchDevice: Device = 'keys'
    ticker.on(Phase.inputs, () => {
        setPadLayer(mode === 'garage' || ceremony || ticker.paused ? 'menu' : 'road')
        const claimed = p1.inputs.padIndex
        pads.update(
            seats.map((seat) => seat.inputs),
            { joining: mode === 'garage' && seats.length < MAX_SEATS, roaming: mode === 'drive' && seats.length === 1 },
        )
        if (p1.inputs.padIndex !== claimed) saveSeats()
        // A copy: a player's button can end their seat
        for (const seat of [...seats]) {
            seat.inputs.update()
            if (!ticker.paused) seat.rumble.update(ticker.delta)
        }
        if (bench.inputs.device !== benchDevice) {
            benchDevice = bench.inputs.device
            builder.refreshDevice()
        }
    })
    /** Lights green and out of the tent: the weapons are live. */
    const fighting = () => mode === 'drive' && !race?.holding && !ceremony
    ticker.on(Phase.player, () => {
        for (const seat of seats) {
            seat.player.update()
            const intent = seat.combatant.intent
            intent.gun = seat.player.fire.gun
            intent.rockets = seat.player.fire.rockets
            intent.bombs = seat.player.fire.bombs
        }
        combat.active = fighting()
    })
    ticker.on(Phase.vehiclePre, () => {
        turnTable(ticker.delta)
        for (const seat of driving()) {
            seat.vehicle.updatePrePhysics(controls(seat), ticker)
            // The road's relief in the hands (?relief): washboard buzzes the light motor, holes thump
            if (mode === 'drive' && seat.vehicle.reliefRate) seat.rumble.add(seat.vehicle.reliefRate * 0.4, seat.vehicle.reliefRate * 0.9)
        }
        rivals?.updatePre(ticker, mode !== 'drive' || !!race?.holding || !!ceremony, fighting())
    })
    ticker.on(Phase.physics, () => physics.step(ticker.deltaScaled))
    ticker.on(Phase.vehiclePost, () => {
        if (mode === 'drive') race?.update(ticker.delta)
        for (const seat of driving()) {
            const car = seat.vehicle
            car.updatePostPhysics(ticker)
            seat.travel.copy(car.velocity).divideScalar(Math.max(ticker.delta, 1e-4))
            if (car.position.y < (world?.def.floor ?? -20)) {
                if (!(world?.def.deadly && mode === 'drive' && combat.fall(seat.combatant))) respawnSeat(seat)
            }
            if (car.wheelsInContact === 0) seat.airborne += ticker.delta
            else {
                const landing = mode === 'drive' && seat.airborne > 0.35 ? Math.min(1, seat.airborne - 0.25) : 0
                if (landing) seat.rumble.add(0.2 + 0.5 * landing, 0.1 + 0.3 * landing)
                seat.airborne = 0
            }
            if (mode === 'drive') seat.run?.update(ticker.delta, car.position, seat.travel)
            // Fell off a book onto the desk: there's no driving back up, so it goes back by itself
            if (world?.def.desk && seat.run && seat.combatant.alive && car.position.y > (world.def.floor ?? -20) && seat.run.sunkFor > 2) {
                seat.run.sunkFor = 0
                respawnSeat(seat)
            }
        }
        rivals?.updatePost(ticker)
        const cars = [...driving().map((seat) => seat.vehicle), ...(rivals?.list.map((rival) => rival.vehicle) ?? [])]
        // ?dust: every car's wheels throw up the ground
        if (world?.dust && mode === 'drive') for (const car of cars) world.dust.kick(car, ticker.delta)
        world?.desk?.room.update()
        world?.desk?.loose?.update(mode === 'drive' ? cars : [], ticker.deltaScaled)
        // ?trail: every car's tyres mark the road
        if (world?.track.marks && mode === 'drive') for (const car of cars) world.track.marks.record(car.wheels, car.slide)
        if (mode === 'drive' && world && race && standings && !ceremony) {
            for (const seat of driving()) if (seat.run) standings.track(seat.combatant.id, seat.run.distance, ticker.elapsed)
            rivals?.list.forEach((rival) => standings.track(rival.combatant.id, rival.distance(world.track), ticker.elapsed))
            race.classify([...seats, ...(rivals?.list ?? [])].map(({ combatant }) => ({ id: combatant.id, progress: standings.progressOf(combatant.id) })))
            raceCalls?.update(
                driving().flatMap((seat) => (seat.run && !seat.run.done ? [seat.combatant.id] : [])),
                standings,
            )
        }
        // Low-g worlds: lighter gravity only while a car has no wheel on the ground
        if (world) for (const car of cars) world.airborne(car)
        combat.update(ticker.delta, ticker.deltaScaled)
        // The tyres' slide: the loudest of the players'
        let slide = 0
        let ground: SurfaceId = 'asphalt'
        for (const seat of driving()) {
            const rear = seat.vehicle.wheels.slice(2).find((wheel) => wheel.inContact)
            if (rear && seat.vehicle.slide > slide) [slide, ground] = [seat.vehicle.slide, rear.surface]
        }
        combat.sfx.slide(mode === 'drive' ? slide : 0, ground)
        const sounds: CarSound[] = []
        for (const seat of driving()) if (seat.voice) sounds.push({ vehicle: seat.vehicle, controls: controls(seat), profile: seat.voice, player: true })
        if (mode === 'drive') rivals?.list.forEach((rival) => sounds.push({ vehicle: rival.vehicle, controls: rival.controls, profile: rivalVoice(rival), player: false }))
        carAudio.update(sounds, driving().map((seat) => seat.vehicle), cameraRight.setFromMatrixColumn(stage.camera.matrixWorld, 0), mode === 'drive', ticker.delta)
        music.update()
    })
    ticker.on(Phase.visuals, () => {
        for (const seat of driving()) seat.visual.update(controls(seat), ticker)
        rivals?.updateVisuals(ticker)
        combat.updateVisuals(ticker.delta)
        podium?.update(ticker.delta)
    })
    ticker.on(Phase.camera, () => {
        stage.updateFraming(ticker.delta)
        for (const seat of driving()) {
            const cam = seat.camera
            cam.look(seat.inputs.look.x, seat.inputs.look.y, ticker.delta)
            cam.boost = mode === 'drive' ? seat.vehicle.boostLevel : 0
            cam.update(ceremony ? ceremony.focus : seat === p1 ? cameraTarget(ticker.delta) : seat.vehicle.position, ticker.delta, seat.travel)
        }
        stage.followShadow(mode === 'drive' ? camera.focusPoint : vehicle.position, stage.camera, mode === 'drive' ? camera.reach : undefined)
    })
    ticker.on(Phase.ui, () => {
        if (mode === 'garage') showSeats()
        if (mode !== 'drive') return
        hud.update(ticker.delta, ticker.elapsed, ticker.scale, camera.theta)
    })
    ticker.on(Phase.render, () => {
        autoQuality.frame(performance.now())
        world?.track.marks?.flush(stage.renderer)
        world?.dust?.update(ticker.delta, stage.camera)
        refreshViews()
        if (gathered) stage.render(mode !== 'drive' || !race || race.state === 'grid')
    })

    await stage.renderer.setAnimationLoop((time) => ticker.update(time))
    const nextFrame = () => new Promise((done) => requestAnimationFrame(done))
    void Promise.race([joined, new Promise((late) => setTimeout(late, 2500))])
        .then(nextFrame)
        .then(nextFrame) // their lamps are on by now, if it's dark
        .then(() => stage.prepare())
        .catch((error) => console.warn('shaders not prepared', error))
        .finally(() => (gathered = true))
    // A few frames in (the first ones compile the new world's shaders), lift the curtain
    if (curtain) {
        let frames = 0
        const wait = () => {
            if (!gathered || ++frames < 4) return void requestAnimationFrame(wait)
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
                combat, rivals, me, arms, hud, standings, carAudio, music, announcer, reactions, raceCalls, inputs, rumble, pads, pauseMenu, pause, resume,
                seats, addSeat, removeSeat, stepGuestCar, takeBench,
                get bench() { return bench },
                get carId() { return carId },
                selectCar, setBuild, enterGarage, enterDrive, showBay, fitCheck,
                career, tally, slip, startCeremony, endCeremony, nextFromResult,
                get build() { return build },
                get mode() { return mode },
                get podium() { return podium },
                get ceremony() { return ceremony },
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
