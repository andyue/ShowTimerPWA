import { useEffect, useRef, useState } from 'react'
import { readClientLink } from '../services/ClientLink'
import { prepareViewerPush } from '../services/ViewerPush'

export default function ClientJoinPage() {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [camera, setCamera] = useState<'off' | 'opening' | 'on'>('off')
  const videoRef = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const frame = useRef(0)
  const attempt = useRef(0)

  function closeCamera() {
    attempt.current += 1
    cancelAnimationFrame(frame.current)
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
  }

  useEffect(() => {
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      void prepareViewerPush(true).catch(() => {})
    }
    return () => closeCamera()
  }, [])

  function join(value: string) {
    try {
      location.hash = readClientLink(value)
      closeCamera()
      return true
    } catch {
      setError('Use a ShowTimer viewer QR code or paste the full viewer link for this version.')
      return false
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is unavailable here. Paste the viewer link below.')
      return
    }
    const currentAttempt = ++attempt.current
    setError('')
    setCamera('opening')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      const video = videoRef.current
      if (attempt.current !== currentAttempt || !video) {
        media.getTracks().forEach(track => track.stop())
        return
      }
      stream.current = media
      video.srcObject = media
      const { default: decode } = await import('jsqr')
      if (attempt.current !== currentAttempt) return
      await video.play()
      if (attempt.current !== currentAttempt) return
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('Camera frame unavailable.')
      let lastScan = 0
      let previousCode = ''
      function scan(now: number) {
        if (!video || !context || attempt.current !== currentAttempt) return
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && now - lastScan >= 125) {
          lastScan = now
          const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
          const width = Math.round(video.videoWidth * scale)
          const height = Math.round(video.videoHeight * scale)
          if (width && height) {
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width
              canvas.height = height
            }
            context.drawImage(video, 0, 0, width, height)
            const code = decode(context.getImageData(0, 0, width, height).data, width, height, { inversionAttempts: 'dontInvert' })
            if (code && code.data !== previousCode) {
              previousCode = code.data
              if (join(code.data)) return
            }
          }
        }
        frame.current = requestAnimationFrame(scan)
      }
      setCamera('on')
      frame.current = requestAnimationFrame(scan)
    } catch {
      if (attempt.current !== currentAttempt) return
      closeCamera()
      setCamera('off')
      setError('Could not open the camera. Check camera permission or paste the viewer link below.')
    }
  }

  return <main className="client-join">
    <h1>ShowTimer Client</h1>
    <section className="client-join-scanner" aria-labelledby="client-scan-heading">
      <h2 id="client-scan-heading">Scan a viewer QR code</h2>
      <div className="client-camera" hidden={camera !== 'on'}>
        <video ref={videoRef} muted playsInline aria-label="QR code camera preview" />
      </div>
      {camera === 'on' ? <button onClick={() => { closeCamera(); setCamera('off') }}>Stop camera</button> :
        <button disabled={camera === 'opening'} onClick={() => void startCamera()}>{camera === 'opening' ? 'Opening camera…' : 'Scan QR code'}</button>}
    </section>
    <form onSubmit={event => { event.preventDefault(); join(link) }}>
      <label className="field"><span>Paste a viewer link</span>
        <input type="url" inputMode="url" autoCapitalize="none" autoComplete="off" value={link}
          onChange={event => { setLink(event.target.value); setError('') }} required />
      </label>
      <button type="submit">Join broadcast</button>
    </form>
    {error && <p role="alert">{error}</p>}
  </main>
}
