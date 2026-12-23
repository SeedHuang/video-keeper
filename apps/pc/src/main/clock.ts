export interface Clock {
  now(): number
}

const bootWall = Date.now()
const bootPerf = performance.now()

export const systemClock: Clock = {
  now: () => bootWall + Math.round(performance.now() - bootPerf),
}

export function fixedClock(t: number): Clock {
  return { now: () => t }
}
