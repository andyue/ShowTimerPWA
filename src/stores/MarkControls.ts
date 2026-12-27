import { createContext, useContext } from 'react'

export const MarkControls = createContext<{
  enabled: boolean
  toggle: () => void
  add: () => void
  filter: string[]
  setFilter: (ids:string[]) => void
} | null>(null)

export function useMarkControls() {
  const controls = useContext(MarkControls)
  if (!controls) throw Error('Master mark controls missing')
  return controls
}
