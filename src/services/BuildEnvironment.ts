export const isStaging = import.meta.env.VITE_STAGING === 'true'

export function storageKey(key: string) {
  return isStaging ? `staging:${key}` : key
}
