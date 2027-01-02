// Every lap, by id (`?map=<id>`), in the order the paddock shows them: the first is where a new player starts.

import type { MapDef } from '../map/types'
import { desk } from './desk'
import { mars } from './mars'
import { moon } from './moon'
import { redMesa } from './redMesa'

export const maps: Record<string, MapDef> = {
    [desk.id]: desk,
    [redMesa.id]: redMesa,
    [mars.id]: mars,
    [moon.id]: moon,
}

/** The lap a first visit opens on. */
export const firstLap = desk
