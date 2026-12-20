import { useId, type ReactNode } from 'react'
import { titles, type ToolId, type useToolLayout } from '../services/useToolLayout'

export type ToolLayout = ReturnType<typeof useToolLayout>

export default function ToolStack({ layout, children }: {
  layout: ToolLayout
  children: Record<ToolId, ReactNode>
}) {
  const prefix = useId()
  return <div className="page-content tool-content">
    {layout.order.map((id, index) => {
      const title = titles[id]
      const open = !layout.collapsed.includes(id)
      const bodyId = prefix + id
      return <section key={id} data-tool={id} className="tool-section" aria-label={title}>
        <div className="tool-bar">
          <h2>
            <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => layout.toggle(id)}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
              {title}
            </button>
          </h2>
          {([-1, 1] as const).map(delta => {
            const label = 'Move ' + title + (delta < 0 ? ' up' : ' down')
            return <button key={delta} type="button" aria-label={label} title={label}
              disabled={!layout.order[index + delta]}
              onClick={event => {
                const bar = event.currentTarget.parentElement
                layout.move(id, delta)
                requestAnimationFrame(() => bar?.scrollIntoView({ block: 'nearest' }))
              }}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path d={delta < 0 ? 'M9 15V3M3.5 8.5 9 3l5.5 5.5' : 'M9 3v12m-5.5-5.5L9 15l5.5-5.5'} />
              </svg>
            </button>
          })}
        </div>
        <div id={bodyId} hidden={!open} className="tool-body">{children[id]}</div>
      </section>
    })}
  </div>
}
