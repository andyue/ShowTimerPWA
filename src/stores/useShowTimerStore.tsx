import type { CueTag } from '../services/CueTags'
import {
  createContext,
  useContext,
} from 'react'

import type { PauseRecord } from '../models/SegmentResult'
import type { ShowProject } from '../models/ShowProject'

export type TimerRunStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'finished'

export interface TimerRunState {
  status: TimerRunStatus
  currentSegmentIndex: number
  startedAtIso: string
  startedAtMs: number
  nowMs: number
  pauses: PauseRecord[]
}

export interface ShowTimerStoreValue {
  project: ShowProject
  timerRun: TimerRunState
  undoLabel:string
  redoLabel:string
  undo:()=>void
  redo:()=>void
  historyVersion:number
  receiveEdit:(op:import('../services/CueEdits').Edit,actor:string)=>boolean
  restoreBroadcastState: (project: ShowProject, run: TimerRunState) => void

  setTCSettings: (settings: import('../services/TimecodeSettings').TimecodeSettings) => void
  setProjectName: (name: string) => void

  addAct: () => void
  addIntermission: () => void

  updateSegmentName: (
    segmentId: string,
    name: string,
  ) => void

  updateSegmentDuration: (
    segmentId: string,
    plannedSeconds: number,
  ) => void

  moveSegment: (
    segmentId: string,
    direction: 'up' | 'down',
  ) => void

  deleteSegment: (segmentId: string) => void

  exportExcel: () => void
  importExcel: (file: File) => Promise<void>
  resetShow: () => void
  resetProject: () => void

  pauseShow: () => void
  resumeShow: () => void
  updatePauseNote: (pauseId: string, note: string) => void
  startShow: () => void
  nextSegment: () => void
  resetRun: () => void
  toggleSubTimer: () => void
  resetSubTimer: () => void
  updateSubTimerNote: (id: string, note: string) => void
  moveCueMark: (id: string, direction: string) => void
  selectedTagIds: string[]
  setSelectedTagIds: (ids: string[]) => void
  setCueTags: (tags: CueTag[]) => void
  setCueMarkTags: (id: string, ids: string[]) => void
  addCueMark: (tagIds?: string[]) => void
  setCueTC: (id: string, timecode?: string) => void
  updateCueMarkTime: (id: string, seconds: number) => void
  updateCueMarkNote: (
    cueMarkId: string,
    note: string,
  ) => void
  deleteCueMark: (cueMarkId: string) => void
}

export const ShowTimerContext =
  createContext<ShowTimerStoreValue | undefined>(
    undefined,
  )

export function useShowTimerStore() {
  const context =
    useContext(ShowTimerContext)

  if (!context) {
    throw new Error(
      'useShowTimerStore must be used inside ShowTimerProvider',
    )
  }

  return context
}
