export interface ShellState {
  isQuitting: boolean
  hasTray: boolean
}

export function shouldQuitOnClose(state: ShellState): boolean {
  return state.isQuitting || !state.hasTray
}
