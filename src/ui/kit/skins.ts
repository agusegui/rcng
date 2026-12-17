// Every car's own dash. A skin is the cluster the car would have from the factory: the
// housing's moulding, its bezel metal, the gauge face and ink, the lamp and LCD colour.
// The shared skin dresses whatever belongs to the race rather than a car (the console).
//
// `pod` is the race pod's palette (Paper: "Kit — Pods with nav · all skins"). The pod is one
// build for every car: the gauge faces, ticks and needle are shared (podInk); a car brings
// its housing, the bezels' tone, its window glass and the one LCD colour everything lit
// is drawn in. The rest of the skin dresses the garage.

import type { VehicleId } from '../../data/vehicles'
import type { Stop } from './svg'

export interface Skin {
    name: string
    /** Housing moulding, top to bottom. */
    housing: [string, string]
    /** The stripe across the housing. */
    accent: string
    bezel: Bezel
    /** Gauge face, centre to rim. */
    face: [string, string]
    /** Gauge numerals and ticks. */
    ink: string
    needle: string
    red: string
    /** Lit lamps, telltales and segment cells. */
    lamp: string
    lampOff: string
    /** LCD glass and its digits. */
    lcd: string
    lcdInk: string
    /** A thin ring inside the gauge face, if the car has one. */
    ring: string | null
    /** `vfd`: a bar tach behind glass instead of a needle (the Wedge). */
    form: 'needle' | 'vfd'
    /** Labels printed on the housing. */
    label: string
    pod: PodSkin
}

export interface PodSkin {
    /** `needle`: round tach and nav eyes; `pixel`: the Wedge's dot-matrix screens in a squared housing. */
    form: 'needle' | 'pixel'
    housing: string
    /** A light housing: window lips sit outside the glass, in white. */
    light: boolean
    /** The eyes' bezel, its lit top edge and shaded bottom edge. */
    bezel: string
    sheen: string
    shade: string
    /** The channel the boost and lap arcs run in. */
    track: string
    /** Every window's glass, and the nav screen. */
    well: string
    /** The light along each window's edge. */
    lip: string
    label: string
    /** The arms' icons. */
    icon: string
    /** The car's LCD colour: digits, cells, arcs, the route. */
    accent: string
    /** The highlight along the top of the player bevel. */
    bevelSheen: string
}

const darkPod = { light: false, sheen: '#FFFFFF33', shade: '#00000073', lip: '#FFFFFF12', bevelSheen: '#FFFFFF73' }
const lightPod = { light: true, sheen: '#FFFFFFB3', shade: '#00000040', lip: '#FFFFFF80', bevelSheen: '#FFFFFF73' }

/** What every pod shares: the gauge face and its print, the drum, the alarm red. */
export const podInk = {
    face: '#0E0E0E',
    rim: '#000000',
    tick: '#E9E4D4',
    red: '#E0241B',
    needle: '#EF4A2B',
    hub: '#2A2A2A',
    drum: '#050505',
    digits: '#F2F0E8',
    /** Warnings: inverted lines, empty arms, low hull, the lock bracket. */
    alert: '#FF3B30',
    alertInk: '#1A0503',
    /** The car arrow's outline on the nav. */
    arrowEdge: '#F4F1E8',
}

export type Bezel = 'rubber' | 'chrome' | 'gunmetal' | 'titanium'

export const bezels: Record<Bezel, Stop[]> = {
    rubber: [[0, '#4C4C4C'], [0.45, '#202020'], [1, '#0A0A0A']],
    chrome: [[0, '#FFFFFF'], [0.3, '#A4A4A4'], [0.52, '#F2F2F2'], [0.75, '#7A7A7A'], [1, '#D8D8D8']],
    gunmetal: [[0, '#9AA0A6'], [0.45, '#4C5056'], [1, '#25272A']],
    titanium: [[0, '#D7DADD'], [0.5, '#868A8F'], [1, '#4C4F53']],
}

export const skins: Record<VehicleId, Skin> = {
    buggy01: {
        name: 'Buggy', housing: ['#2C2C2C', '#141414'], accent: '#C3262B', bezel: 'rubber', face: ['#1E1E1E', '#0A0A0A'],
        ink: '#F5C866', needle: '#EF4A2B', red: '#E0241B', lamp: '#FFC23D', lampOff: '#2E2718', lcd: '#1B1506', lcdInk: '#FFC23D',
        ring: null, form: 'needle', label: '#BDBDB4',
        pod: { ...darkPod, form: 'needle', housing: '#1F1F1F', bezel: '#2C2C2C', track: '#08080A', well: '#0A0907', label: '#8F8F88', icon: '#C9C9C2', accent: '#FFC23D', bevelSheen: '#FFFFFF59' },
    },
    safari02: {
        name: 'Safari', housing: ['#D6C9A8', '#B7A884'], accent: '#6E7350', bezel: 'chrome', face: ['#1C1C1C', '#090909'],
        ink: '#EEF0E6', needle: '#E0241B', red: '#E0241B', lamp: '#5BD38F', lampOff: '#16261C', lcd: '#07170F', lcdInk: '#5BD38F',
        ring: '#35B07A', form: 'needle', label: '#3E3A2C',
        pod: { ...lightPod, form: 'needle', housing: '#E2DAC4', bezel: '#C4C4BC', track: '#2E2C28', well: '#070A08', label: '#6B6555', icon: '#4A463C', accent: '#5BE08F' },
    },
    wedge03: {
        name: 'Wedge', housing: ['#EEEAE0', '#CCC7BA'], accent: '#141414', bezel: 'rubber', face: ['#140D16', '#07050A'],
        ink: '#F07BEA', needle: '#E04BD8', red: '#FF3B5C', lamp: '#E04BD8', lampOff: '#2A1229', lcd: '#0B060C', lcdInk: '#F07BEA',
        ring: null, form: 'vfd', label: '#3A3A3A',
        pod: { ...lightPod, form: 'pixel', housing: '#CFC9BF', bezel: '#CFC9BF', track: '#2E2C28', well: '#0A070A', label: '#5E5850', icon: '#3F3A35', accent: '#E86BF0' },
    },
    trail04: {
        name: 'Trail', housing: ['#2B2C2E', '#17181A'], accent: '#E07A1F', bezel: 'gunmetal', face: ['#18202B', '#080B10'],
        ink: '#D9E6F5', needle: '#EF4A2B', red: '#E0241B', lamp: '#6FA8F0', lampOff: '#16202E', lcd: '#06101C', lcdInk: '#6FA8F0',
        ring: '#4A8DE0', form: 'needle', label: '#A9AEB4',
        pod: { ...darkPod, form: 'needle', housing: '#23272D', bezel: '#24272C', track: '#08090B', well: '#080A0D', label: '#8F96A0', icon: '#C9CED6', accent: '#6AA8FF' },
    },
    hatch05: {
        name: 'Hatch', housing: ['#F3F3F0', '#D9D9D4'], accent: '#3A3A3C', bezel: 'rubber', face: ['#1E1E1E', '#0A0A0A'],
        ink: '#FF9A3D', needle: '#FF8A1F', red: '#E0241B', lamp: '#FF8A1F', lampOff: '#2C1A0C', lcd: '#1A0E04', lcdInk: '#FF9A3D',
        ring: null, form: 'needle', label: '#3A3A3C',
        pod: { ...lightPod, form: 'needle', housing: '#EAE8E3', bezel: '#C4C4BC', track: '#2E2C28', well: '#0B0907', label: '#66625A', icon: '#46433D', accent: '#FF9A1F' },
    },
    ridge06: {
        name: 'Ridge', housing: ['#A3A7AC', '#6E7277'], accent: '#1A1B1D', bezel: 'titanium', face: ['#14202A', '#05090C'],
        ink: '#8FF3EE', needle: '#3FD6D0', red: '#E0241B', lamp: '#3FD6D0', lampOff: '#0F2626', lcd: '#031012', lcdInk: '#5FE8E2',
        ring: '#3FD6D0', form: 'needle', label: '#24272A',
        pod: { ...lightPod, form: 'needle', housing: '#C2C6CA', bezel: '#B9BDC1', track: '#24272A', well: '#070A0B', lip: '#FFFFFF66', label: '#4F555B', icon: '#3E444A', accent: '#3FE0E0' },
    },
}

/** The race's own hardware (the console): neutral graphite, warm white LCD. */
export const sharedSkin: Skin = {
    ...skins.buggy01,
    name: 'Shared',
    housing: ['#2E2E2E', '#121212'],
    lcd: '#0E0D0B',
    lcdInk: '#F2EEDF',
}

/** Player colours: the number is always shown with the colour. Dark text on P4's yellow. */
/** A car's pod as the garage's CSS variables (--sk-*): its housing, wells, print and lamp. */
export function skinVars(id: VehicleId): Record<string, string> {
    const { pod, red } = skins[id]
    return {
        '--sk-housing': pod.housing,
        '--sk-sheen': pod.sheen,
        '--sk-well': pod.well,
        '--sk-lip': pod.lip,
        '--sk-label': pod.label,
        '--sk-icon': pod.icon,
        '--sk-lamp': pod.accent,
        '--sk-red': red,
    }
}

export const playerColors = ['#E0241B', '#3B6FF0', '#1FA85A', '#F2B705'] as const
/** The same, printed on a black gauge face (the pod's P1 under the drum). */
export const playerInks = ['#FF4A3D', '#5B8CFF', '#3FD07A', '#D9A200'] as const
export const aiColor = '#8C8C84'
export const onColor = (color: string): string => (color === playerColors[3] ? '#111111' : '#FFFFFF')
