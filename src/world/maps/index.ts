// Every lap, by id (`?map=<id>`).

import type { MapDef } from '../map/types'
import { mars } from './mars'
import { moon } from './moon'
import { redMesa } from './redMesa'

export const maps: Record<string, MapDef> = {
    [redMesa.id]: redMesa,
    [mars.id]: mars,
    [moon.id]: moon,
}
