import { createSignal } from "solid-js"

/** The most birds the buffers hold. */
export const maxBirds = 12e3
export const maxTowers = 8

// Each signal reaches both sides: three's props and the kit's uniforms.
export const [birds, setBirds] = createSignal(4e3)
export const [separation, setSeparation] = createSignal(0.5)
export const [alignment, setAlignment] = createSignal(0.5)
export const [cohesion, setCohesion] = createSignal(0.5)
export const [flying, setFlying] = createSignal(true)
export const [ink, setInk] = createSignal("#0d4f7c")

/** Where the kite is, in the scene. */
export const [kite, setKite] = createSignal([7, 7, 0])
export const [towers, setTowers] = createSignal([
  {
    id: 0,
    x: -6,
    z: -1,
    radius: 1.3,
    height: 9,
  },
  {
    id: 1,
    x: 1,
    z: -4,
    radius: 1.7,
    height: 6.5,
  },
  {
    id: 2,
    x: 8,
    z: -5,
    radius: 1.1,
    height: 11,
  },
])

/** Steps the simulation ran. Not a signal: the page samples it once a second. */
export const counters = { steps: 0 }
