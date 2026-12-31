import type { LocationObject } from 'expo-location'

/** Every position the phone gives while the app is in front, for things that need its exact spot. It stays on the phone. */
const listeners = new Set<(pos: LocationObject) => void>()

export const publishPosition = (pos: LocationObject) => listeners.forEach((fn) => fn(pos))

export function listenForPositions(fn: (pos: LocationObject) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
