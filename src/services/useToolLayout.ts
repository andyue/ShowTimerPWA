import { useEffect, useState } from 'react'
import { storageKey } from './BuildEnvironment'

export const titles = {
  timer: 'Timer controls',
  show: 'Show File',
  segments: 'Segment Setup',
  tags: 'Q Mark color tags',
  files: 'Show File Control',
  reset: 'Reset',
  broadcast: 'Broadcast',
  help: 'Help',
}

export type ToolId = keyof typeof titles
const defaults = Object.keys(titles) as ToolId[]
const key = storageKey('showtimer-tools-layout')

function readLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    const known = (ids: unknown): ToolId[] => Array.isArray(ids) ? ids.filter(id => defaults.includes(id)) : []
    return {
      order: [...new Set([...known(saved.order), ...defaults])],
      collapsed: known(saved.collapsed),
    }
  } catch {
    return { order: defaults, collapsed: [] as ToolId[] }
  }
}

export function useToolLayout() {
  const [layout, setLayout] = useState(readLayout)
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(layout)) } catch { /* Session only */ }
  }, [layout])

  function toggle(id: ToolId) {
    setLayout(({ order, collapsed }) => ({
      order,
      collapsed: collapsed.includes(id) ? collapsed.filter(item => item !== id) : [...collapsed, id],
    }))
  }

  function move(id: ToolId, delta: -1 | 1) {
    setLayout(current => {
      const order = [...current.order]
      const from = order.indexOf(id)
      const to = from + delta
      if (from < 0 || to < 0 || to >= order.length) return current
      order.splice(from, 1)
      order.splice(to, 0, id)
      return { ...current, order }
    })
  }

  return { ...layout, toggle, move }
}
