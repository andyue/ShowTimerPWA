export interface TimecodeSettings {
  seconds: number
  follow: boolean
}

export function readTCSettings(value: unknown): TimecodeSettings {
  if (value == null) return {seconds:45,follow:false}
  if (typeof value !== 'object' || !('seconds' in value) || !('follow' in value) ||
      typeof value.seconds !== 'number' || !Number.isInteger(value.seconds) ||
      value.seconds < 1 || value.seconds >= 86400 || typeof value.follow !== 'boolean') {
    throw Error('Invalid Timecode settings. Use 1–86399 seconds and ON or OFF for GO follow TC.')
  }
  return {seconds:value.seconds,follow:value.follow}
}
