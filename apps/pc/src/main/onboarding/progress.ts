import type { DatabaseSync } from 'node:sqlite'

const KEY_STEPS = 'onboarding.completedSteps'
const KEY_DONE = 'onboarding.completed'

export interface ProgressState {
  completedSteps: number[]
  nextStep: number
  completed: boolean
}

function read(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

function write(db: DatabaseSync, key: string, value: string) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}

export function getProgress(db: DatabaseSync): ProgressState {
  const steps = JSON.parse(read(db, KEY_STEPS) ?? '[]') as number[]
  const sorted = [...new Set(steps)].sort((a, b) => a - b)
  return {
    completedSteps: sorted,
    nextStep: Math.min(4, (sorted.at(-1) ?? 0) + 1),
    completed: read(db, KEY_DONE) === '1',
  }
}

export function completeStep(db: DatabaseSync, step: number) {
  const s = getProgress(db)
  const steps = [...new Set([...s.completedSteps, step])].sort((a, b) => a - b)
  write(db, KEY_STEPS, JSON.stringify(steps))
  if (steps.includes(1) && steps.includes(2)) {
    write(db, KEY_DONE, step === 4 ? '1' : read(db, KEY_DONE) ?? '0')
  }
  return getProgress(db)
}

export function isCompleted(s: ProgressState): boolean {
  return s.completedSteps.includes(1) && s.completedSteps.includes(2) && s.completed
}
