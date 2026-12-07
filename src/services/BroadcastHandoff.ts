import type { ShowProject } from '../models/ShowProject'
import type { TimerRunState } from '../stores/useShowTimerStore'
import { validateShowProject } from './JsonProjectService'
import type { PersistentAttention } from './PersistentAttention'
import { isValidTimerRun } from './RunValidation'

export const HANDOFF_CAPABILITY = 'handoff-v1'

export function makeHandoffInvitation(id: string, code: string, serviceUrl: string) {
  const invitation = new URL(location.pathname, location.origin)
  invitation.hash = new URLSearchParams({ handoff: id + '.' + code, service: serviceUrl }).toString()
  return invitation.href
}

export function readHandoffInvitation(value: string, defaultService: string) {
  let invitation = value.trim()
  let serviceUrl = defaultService
  if (invitation.startsWith('https://') || invitation.startsWith('http://')) {
    const params = new URLSearchParams(new URL(invitation).hash.slice(1))
    invitation = params.get('handoff') ?? ''
    serviceUrl = params.get('service') ?? ''
  }
  const match = /^([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{32})$/.exec(invitation)
  if (!match || !serviceUrl) throw new Error('Enter the complete handoff invitation from the controller.')
  return { serviceUrl, id: match[1], code: match[2] }
}

export interface HandoffState {
  project: ShowProject
  run: TimerRunState
  viewerBaseUrl: string
  viewerServiceUrl: string
  attention: PersistentAttention | null
}

export function readHandoffState(value: unknown, receiverOffset: number): HandoffState {
  if (!value || typeof value !== 'object') throw new Error('Missing show state.')
  const state = value as HandoffState & { senderOffset: number }
  const project = validateShowProject(state.project)
  if (!isValidTimerRun(state.run, project.segments.length) || !Number.isFinite(state.senderOffset)) {
    throw new Error('Invalid timer state.')
  }
  const base = new URL(state.viewerBaseUrl)
  const service = new URLSearchParams(base.hash.slice(1)).get('service')
  if (!service) throw new Error('Missing viewer service.')
  const viewerService = new URL(service)
  if (!['ws:', 'wss:'].includes(viewerService.protocol) || viewerService.username || viewerService.password || viewerService.hash) {
    throw new Error('Invalid viewer service.')
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('Invalid viewer address.')
  }

  // Convert the sender's local wall clock to the receiver's via server time.
  const shift = state.senderOffset - receiverOffset
  const run = {
    ...state.run,
    nowMs: Date.now(),
    startedAtMs: state.run.startedAtMs ? state.run.startedAtMs + shift : 0,
    pauses: state.run.pauses.map(pause => ({
      ...pause,
      startedAtMs: pause.startedAtMs + shift,
      endedAtMs: pause.endedAtMs === null ? null : pause.endedAtMs + shift,
    })),
  }
  if (project.subTimer) {
    project.subTimer = {
      ...project.subTimer,
      records: project.subTimer.records.map(record => ({
        ...record,
        startedAtMs: record.startedAtMs + shift,
        endedAtMs: record.endedAtMs === null ? null : record.endedAtMs + shift,
      })),
    }
  }
  const reminder = state.attention
  const attention = reminder && (reminder.phase === 'active' ||
    (reminder.phase === 'complete' && Number.isFinite(reminder.until))) &&
    (reminder.cueMarkId === undefined || typeof reminder.cueMarkId === 'string') &&
    (reminder.note === undefined || typeof reminder.note === 'string') ? reminder : null
  return { project, run, viewerBaseUrl: base.href, viewerServiceUrl: viewerService.href, attention }
}
