import { validateSocketUrl } from './Broadcast'

export function clientPath() {
  return import.meta.env.BASE_URL + 'client/'
}

export function readClientLink(value: string) {
  const link = new URL(value.trim())
  const allowedPaths = [import.meta.env.BASE_URL, clientPath()]
  if (link.origin !== location.origin || !allowedPaths.includes(link.pathname) || link.username || link.password) {
    throw new Error('Use a viewer link for this ShowTimer site.')
  }
  const params = new URLSearchParams(link.hash.slice(1))
  const watch = params.get('watch')
  const token = params.get('token')
  const service = params.get('service')
  if (!watch || !token || !service) throw new Error('Use the read-only viewer QR code or link.')
  return new URLSearchParams({ watch, token, service: validateSocketUrl(service) }).toString()
}
