const day = 86400 * 25
export function formatTC(frame: number) {
  return [Math.floor(frame / 90000) % 24, Math.floor(frame / 1500) % 60,
    Math.floor(frame / 25) % 60, frame % 25].map(n => String(n).padStart(2, '0')).join(':')
}

export function parseTC(text: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d:([01]\d|2[0-4])$/.test(text)) return null
  const [h,m,s,f] = text.split(':').map(Number)
  return ((h*60+m)*60+s)*25+f
}

function fields(frame: number) {
  return [frame%25, Math.floor(frame/25)%60, Math.floor(frame/1500)%60, 32 + Math.floor(frame/90000)%24]
}

export function quarter(frame: number, part: number) {
  const value = fields(frame)[part >> 1]
  return [0xf1, part*16 + ((value >> (4*(part%2))) & 15)]
}

export function locate(frame: number) {
  return [240,127,127,1,1,...fields(frame).reverse(),247]
}

export class Decoder {
  private parts: number[] = []
  reset() { this.parts = [] }
  read(data: ArrayLike<number>) {
    let values: number[]
    let advance = 0
    if (data.length === 10 && data[0] === 240 && data[1] === 127 &&
        data[3] === 1 && data[4] === 1 && data[9] === 247) {
      this.reset()
      values = [data[8],data[7],data[6],data[5]]
    } else if (data[0] === 241 && data.length === 2) {
      const part = data[1] >> 4
      if (part !== this.parts.length) this.reset()
      if (part !== this.parts.length) return
      this.parts.push(data[1] & 15)
      if (part !== 7) return
      values = [0,2,4,6].map(i => this.parts[i] + 16*this.parts[i+1])
      this.reset()
      // Eight forward messages take two frames to transmit.
      advance = 2
    } else return
    const [f,s,m,h] = values
    if ((h >> 5) !== 1 || (h & 31)>23 || m>59 || s>59 || f>24) return null
    return ((((h&31)*60+m)*60+s)*25+f+advance)%day
  }
}

export function optionalTC(value: unknown) {
  if (value == null || value === '') return undefined
  if (typeof value !== 'string' || parseTC(value) === null) throw Error('Invalid timecode. Use HH:MM:SS:FF at 25 fps.')
  return value
}

export interface SharedTC {
  mode: 'IN' | 'OUT'
  frame: number
  running: boolean
  status: string
}

export function projectTC(tc: SharedTC, age: number) {
  if (!Number.isInteger(tc.frame) || tc.frame < 0 || tc.frame >= day ||
      !['IN','OUT'].includes(tc.mode) || typeof tc.status !== 'string') return null
  if (age > 6000 || age < -1500) return 'Sync lost'
  return formatTC(tc.frame + (tc.running ? Math.floor(Math.max(0, age)/40) : 0))
}
