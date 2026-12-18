import { useState } from 'react'

export default function OpenViewerLink() {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  return <details>
    <summary>Open a viewer link</summary>
    <form onSubmit={event => {
      event.preventDefault()
      try {
        const viewer = new URL(link.trim())
        const base = new URL(import.meta.env.BASE_URL, location.origin)
        const params = new URLSearchParams(viewer.hash.slice(1))
        if (viewer.origin !== base.origin || viewer.pathname !== base.pathname ||
            !params.get('watch') || !params.get('token') || !params.get('service')) throw new Error()
        location.assign(viewer.href)
      } catch { setError('Paste a viewer link for this ShowTimer site.') }
    }}>
      <label className="field"><span>Viewer link</span>
        <input type="url" value={link} onChange={event => { setLink(event.target.value); setError('') }} required />
      </label>
      <button type="submit">Open viewer</button>
      {error && <small role="alert">{error}</small>}
    </form>
  </details>
}
