import { EditHistory } from '../services/EditHistory'
import { applyEdit } from '../services/CueEdits'
import { storageKey } from '../services/BuildEnvironment'
import { defaultCueTags } from '../services/CueTags'
import { toggleSubTimer, resetSubTimer } from '../services/SubTimer'
import { insertCueMark, moveCueMark as reorderCueMark } from '../services/CueMarkOrder'
import { isValidTimerRun } from '../services/RunValidation'
import {
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from 'react'

import {
  createShowProject,
  SHOWTIMER_FORMAT_VERSION,
  type ShowProject,
} from '../models/ShowProject'

import {
  createAct,
  createIntermission,
  type ShowSegment,
} from '../models/ShowSegment'

import {
  clearProject,
  loadProject,
  saveProject,
} from '../services/ProjectStore'

import {
  downloadProjectCsv,
  importProjectFromCsvFile,
} from '../services/ExcelExporter'

import {
  createSegmentResult,
  formatTimerSeconds,
  getRunElapsedSeconds,
  getPausedMs,
  pauseRun,
  resumeRun,
  closePauses,
} from '../services/TimerEngine'

import {
  ShowTimerContext,
  type TimerRunState,
  type ShowTimerStoreValue,
} from './useShowTimerStore'

interface ShowTimerProviderProps {
  children: ReactNode
}

const idleTimerRun: TimerRunState = {
  status: 'idle',
  currentSegmentIndex: -1,
  startedAtIso: '',
  startedAtMs: 0,
  nowMs: 0,
  pauses: [],
}

function createIdleTimerRun(
  segmentIndex: number,
): TimerRunState {
  return {
    ...idleTimerRun,
    currentSegmentIndex: segmentIndex,
  }
}

function createRunningTimerRun(
  segmentIndex: number,
  now = new Date(),
): TimerRunState {
  return {
    status: 'running',
    currentSegmentIndex: segmentIndex,
    startedAtIso: now.toISOString(),
    startedAtMs: now.getTime(),
    nowMs: now.getTime(),
    pauses: [],
  }
}

const RUN_STORAGE_KEY = storageKey('showtimer-run')

export function ShowTimerProvider({
  children,
}: ShowTimerProviderProps) {
  const [tagSelection, setTagSelection] = useState<{ projectId: string; ids: string[] }>({ projectId: '', ids: [] })
  const [project, setProject] = useState<ShowProject>(
    () => {
      const savedProject = loadProject()

      return savedProject ? { ...savedProject, cueTags: savedProject.cueTags ?? defaultCueTags() } : createShowProject()
    },
  )

  const currentProjectRef=useRef(project)
  const [history]=useState(()=>new EditHistory())
  const [historyVersion,bumpHistory]=useState(0)
  const lastFinishedRun = useRef('')

  const [timerRun, setTimerRun] =
    useState<TimerRunState>(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(RUN_STORAGE_KEY) || 'null')
        if (saved?.projectId === project.projectId && isValidTimerRun(saved.run, project.segments.length)) {
          return { ...saved.run, nowMs: Date.now() }
        }
      } catch { /* Ignore invalid saved sessions. */ }
      return idleTimerRun
    })

  useEffect(() => {
    if (timerRun.status !== 'running' && timerRun.status !== 'paused') {
      return
    }

    const intervalId = window.setInterval(
      () =>
        setTimerRun((current) =>
          (current.status === 'running' || current.status === 'paused')
            ? {
                ...current,
                nowMs: Date.now(),
              }
            : current,
        ),
      250,
    )

    return () =>
      window.clearInterval(intervalId)
  }, [timerRun.status])

  const savedRunJson = JSON.stringify({ projectId: project.projectId, run: { ...timerRun, nowMs: 0 } })
  useEffect(() => {
    try { localStorage.setItem(RUN_STORAGE_KEY, savedRunJson) } catch { /* Keep the timer running if storage is full. */ }
  }, [savedRunJson])

  function pauseShow() { setTimerRun(current => pauseRun(current, Date.now())) }
  function resumeShow() { setTimerRun(current => resumeRun(current, Date.now())) }
  function updatePauseNote(pauseId: string, note: string) {
    setTimerRun(current => ({ ...current, pauses: current.pauses.map(p => p.id === pauseId ? { ...p, note } : p) }))
    updateProject(current => ({ ...current, results: current.results.map(result => ({ ...result,
      pauses: result.pauses?.map(p => p.id === pauseId ? { ...p, note } : p),
    })) }))
  }

  function replaceProject(
    nextProject: ShowProject,
  ) {
    history.clear()
    currentProjectRef.current=nextProject
    setProject(nextProject)
    saveProject(nextProject)
    setTimerRun(idleTimerRun)
  }

  function commit(next:ShowProject) {
    saveProject(next)
    currentProjectRef.current=next
    setProject(next)
  }

  function updateProject(updater:(current:ShowProject)=>ShowProject,group='',actor='Master') {
    // Serialize WebSocket and local edits even when React batches multiple events.
    const current=currentProjectRef.current
    const result=updater(current)
    if(result===current)return false
    const next={...result,version:SHOWTIMER_FORMAT_VERSION,updatedAt:new Date().toISOString()}
    commit(next)
    history.record(current,next,actor,group)
    return true
  }

  const activeRun=timerRun.status==='running'||timerRun.status==='paused'
  function replay(direction:'undo'|'redo') {
    history.apply(direction,currentProjectRef.current,activeRun,next=>{
      commit(next)
      bumpHistory(n=>n+1)
    })
  }

  function setProjectName(name: string) {
    updateProject((current) => ({
      ...current,
      projectName: name,
    }), 'name')
  }

  function addAct() {
    if (timerRun.status === 'running' || timerRun.status === 'paused') return
    updateProject((current) => {
      const actNumber =
        countActs(current.segments) + 1

      const segment: ShowSegment = {
        ...createAct(`Act ${actNumber}`),
        order: current.segments.length,
      }

      return {
        ...current,
        segments: [
          ...current.segments,
          segment,
        ],
      }
    })
  }

  function addIntermission() {
    if (timerRun.status === 'running' || timerRun.status === 'paused') return
    updateProject((current) => {
      const intermissionCount =
        current.segments.filter(
          (segment) =>
            segment.type === 'intermission',
        ).length

      const defaultName =
        intermissionCount === 0
          ? 'Intermission'
          : `Intermission ${
              intermissionCount + 1
            }`

      const segment: ShowSegment = {
        ...createIntermission(
          defaultName,
          20 * 60,
        ),
        order: current.segments.length,
      }

      return {
        ...current,
        segments: [
          ...current.segments,
          segment,
        ],
      }
    })
  }

  function updateSegmentName(
    segmentId: string,
    name: string,
  ) {
    updateProject((current) => ({
      ...current,
      segments: current.segments.map(
        (segment) =>
          segment.id === segmentId
            ? {
                ...segment,
                name,
              }
            : segment,
      ),
    }), 'segment-name:'+segmentId)
  }

  function updateSegmentDuration(
    segmentId: string,
    plannedSeconds: number,
  ) {
    const safeSeconds = Math.max(
      0,
      Math.floor(plannedSeconds),
    )

    updateProject((current) => ({
      ...current,
      segments: current.segments.map(
        (segment) =>
          segment.id === segmentId
            ? {
                ...segment,
                plannedSeconds:
                  safeSeconds,
              }
            : segment,
      ),
    }), 'duration:'+segmentId)
  }

  function moveSegment(
    segmentId: string,
    direction: 'up' | 'down',
  ) {
    if (timerRun.status === 'running' || timerRun.status === 'paused') return
    updateProject((current) => {
      const currentIndex =
        current.segments.findIndex(
          (segment) =>
            segment.id === segmentId,
        )

      if (currentIndex < 0) {
        return current
      }

      const targetIndex =
        direction === 'up'
          ? currentIndex - 1
          : currentIndex + 1

      if (
        targetIndex < 0 ||
        targetIndex >=
          current.segments.length
      ) {
        return current
      }

      const reordered = [
        ...current.segments,
      ]

      const [movedSegment] =
        reordered.splice(
          currentIndex,
          1,
        )

      if (!movedSegment) {
        return current
      }

      reordered.splice(
        targetIndex,
        0,
        movedSegment,
      )

      return {
        ...current,
        segments: reordered.map(
          (segment, index) => ({
            ...segment,
            order: index,
          }),
        ),
      }
    })
  }

  function deleteSegment(
    segmentId: string,
  ) {
    if (timerRun.status === 'running' || timerRun.status === 'paused') return
    updateProject((current) => ({
      ...current,
      segments: current.segments
        .filter(
          (segment) =>
            segment.id !== segmentId,
        )
        .map((segment, index) => ({
          ...segment,
          order: index,
        })),
    }))
  }

  function exportExcel() {
    downloadProjectCsv(project)
  }

  async function importExcel(file: File) {
    const importedProject =
      await importProjectFromCsvFile(file)

    replaceProject(importedProject)
  }

  function resetProject() {
    clearProject()

    const newProject =
      createShowProject()

    replaceProject(newProject)
  }

  function resetShow() {
    updateProject((current) => ({
      ...current,
      results: [],
    }))

    setTimerRun(
      project.segments.length > 0
        ? createIdleTimerRun(0)
        : idleTimerRun,
    )
  }

  function startShow() {
    if (timerRun.status !== 'idle') return
    if (project.segments.length === 0) {
      return
    }

    const segmentIndex =
      timerRun.currentSegmentIndex >= 0 &&
      timerRun.currentSegmentIndex <
        project.segments.length
        ? timerRun.currentSegmentIndex
        : 0

    setTimerRun(
      createRunningTimerRun(segmentIndex),
    )
  }

  function nextSegment() {
    if (
      (timerRun.status !== 'running' && timerRun.status !== 'paused') ||
      timerRun.currentSegmentIndex < 0
    ) {
      return
    }

    const segment =
      project.segments[
        timerRun.currentSegmentIndex
      ]

    if (!segment) {
      setTimerRun(idleTimerRun)
      return
    }

    const runIdentity = `${timerRun.currentSegmentIndex}:${timerRun.startedAtIso}`
    if (lastFinishedRun.current === runIdentity) return
    lastFinishedRun.current = runIdentity
    const now = new Date()
    const elapsedSeconds =
      getRunElapsedSeconds(
        timerRun,
        now.getTime(),
      )

    const result = createSegmentResult(
      segment,
      elapsedSeconds,
      timerRun.startedAtIso,
      now.toISOString(),
    )

    result.pauses = closePauses(timerRun, now.getTime())
    result.pausedSeconds = Math.floor(getPausedMs(timerRun, now.getTime()) / 1000)
    result.totalSeconds = Math.floor((now.getTime() - timerRun.startedAtMs) / 1000)

    updateProject((currentProject) => ({
      ...currentProject,
      results: [
        ...currentProject.results,
        result,
      ],
    }))

    const nextSegmentIndex =
      timerRun.currentSegmentIndex + 1

    if (
      nextSegmentIndex >= project.segments.length
    ) {
      setTimerRun({
        ...idleTimerRun,
        status: 'finished',
        nowMs: now.getTime(),
      })
      return
    }

    const nextSegment =
      project.segments[nextSegmentIndex]

    if (nextSegment?.type === 'intermission') {
      setTimerRun(
        createRunningTimerRun(
          nextSegmentIndex,
          now,
        ),
      )
      return
    }

    setTimerRun(
      createIdleTimerRun(nextSegmentIndex),
    )
  }

  function resetRun() {
    setTimerRun(idleTimerRun)
  }

  const selectedTagIds = tagSelection.projectId === project.projectId ? tagSelection.ids.filter(id => project.cueTags?.some(tag => tag.id === id)) : []

  function addCueMark(tagIds = selectedTagIds) {
    const active = timerRun.status === 'running' || timerRun.status === 'paused'
    const segment = active ? project.segments[timerRun.currentSegmentIndex] : undefined

    const now = new Date()
    const elapsedSeconds =
      getRunElapsedSeconds(
        timerRun,
        now.getTime(),
      )

    updateProject((currentProject) => ({
      ...currentProject,
      cueMarks: insertCueMark(
        currentProject.cueMarks,
        {
          id: crypto.randomUUID(),
          label: `M${
            getNextCueMarkNumber(
              currentProject.cueMarks,
            )
          }`,
          segmentId: segment?.id ?? '',
          segmentOrder: segment?.order ?? 0,
          segmentName: segment?.name ?? 'Note',
          segmentType: segment?.type ?? 'act',
          elapsedSeconds,
          note: '',
          tagIds: tagIds.filter(id => currentProject.cueTags?.some(tag => tag.id === id)),
          createdAt: now.toISOString(),
        },
      ),
    }))
  }

  function changeSubTimer(reset: boolean) {
    const now = Date.now()
    updateProject(current => {
      const previous = current.subTimer?.records.at(-1)
      const segmentIndex = timerRun.status === 'finished'
        ? current.segments.length - 1
        : Math.max(0, timerRun.currentSegmentIndex)
      const segment = current.segments[segmentIndex]
      const subTimer = reset
        ? resetSubTimer(current.subTimer, now)
        : toggleSubTimer(current.subTimer, now, segment?.name ?? '')
      const completed = subTimer.records.at(-1)
      // Save the interval and its cue in one update; resetting a stopped timer adds nothing.
      if (!previous || previous.endedAtMs !== null || !completed || completed.endedAtMs === null) {
        return { ...current, subTimer }
      }
      const active = timerRun.status === 'running' || timerRun.status === 'paused'
      const finalResult = timerRun.status === 'finished' ? current.results.at(-1) : undefined
      const elapsedSeconds = active ? getRunElapsedSeconds(timerRun, now) : finalResult?.elapsedSeconds ?? 0
      const duration = (completed.endedAtMs - completed.startedAtMs) / 1000
      return {
        ...current,
        subTimer,
        cueMarks: insertCueMark(current.cueMarks, {
          id: crypto.randomUUID(),
          label: `M${getNextCueMarkNumber(current.cueMarks)}`,
          segmentId: segment?.id ?? '',
          segmentOrder: segment?.order ?? 0,
          segmentName: segment?.name ?? 'No segment',
          segmentType: segment?.type ?? 'act',
          elapsedSeconds,
          tagIds: selectedTagIds,
          note: `Sub Timer duration ${formatTimerSeconds(duration)}`,
          createdAt: new Date(now).toISOString(),
        }),
      }
    })
  }

  function updateCueMarkNote(
    cueMarkId: string,
    note: string,
  ) {
    updateProject((currentProject) => ({
      ...currentProject,
      cueMarks: currentProject.cueMarks.map(
        (cueMark) =>
          cueMark.id === cueMarkId
            ? {
                ...cueMark,
                note,
              }
            : cueMark,
      ),
    }), 'note:'+cueMarkId)
  }

  function moveCueMark(id: string, direction: string) {
    updateProject(currentProject => ({
      ...currentProject,
      cueMarks: reorderCueMark(currentProject.cueMarks, id, direction),
    }))
  }

  function deleteCueMark(cueMarkId: string) {
    updateProject((currentProject) => ({
      ...currentProject,
      cueMarks: currentProject.cueMarks.filter(
        (cueMark) =>
          cueMark.id !== cueMarkId,
      ),
    }))
  }

  const value: ShowTimerStoreValue = {
    project,
    timerRun,
    undoLabel:history.available('undo',activeRun),
    redoLabel:history.available('redo',activeRun),
    undo:()=>replay('undo'),
    redo:()=>replay('redo'),
    historyVersion,
    receiveEdit:(op,actor)=>updateProject(p=>applyEdit(p,timerRun,op,Date.now()),'',actor),
    restoreBroadcastState: (nextProject, nextRun) => {
      lastFinishedRun.current = ''
      history.clear()
      currentProjectRef.current=nextProject
      setProject(nextProject)
      setTimerRun(nextRun)
      try {
        saveProject(nextProject)
        localStorage.setItem(RUN_STORAGE_KEY, JSON.stringify({ projectId: nextProject.projectId, run: nextRun }))
      } catch { /* Keep the transferred show active if local storage is full. */ }
    },
    setTCSettings: timecodeSettings => updateProject(current=>({...current,timecodeSettings})),
    setProjectName,
    addAct,
    addIntermission,
    updateSegmentName,
    updateSegmentDuration,
    moveSegment,
    deleteSegment,
    exportExcel,
    importExcel,
    resetShow,
    resetProject,
    pauseShow,
    resumeShow,
    updatePauseNote,
    startShow,
    nextSegment,
    resetRun,
    toggleSubTimer: () => changeSubTimer(false),
    resetSubTimer: () => changeSubTimer(true),
    updateSubTimerNote: (id, note) => updateProject(current => ({
      ...current,
      subTimer: current.subTimer ? { ...current.subTimer, records: current.subTimer.records.map(record => record.id === id ? { ...record, note } : record) } : undefined,
    })),
    selectedTagIds,
    setSelectedTagIds: ids => setTagSelection({ projectId: project.projectId, ids }),
    setCueTags: tags => updateProject(current => ({ ...current, cueTags: tags,
      cueMarks: current.cueMarks.map(mark => ({ ...mark, tagIds: (mark.tagIds ?? []).filter(id => tags.some(tag => tag.id === id)) })),
    })),
    setCueMarkTags: (id, ids) => updateProject(current => ({ ...current,
      cueMarks: current.cueMarks.map(mark => mark.id === id ? { ...mark, tagIds: ids.filter(tagId => current.cueTags?.some(tag => tag.id === tagId)) } : mark),
    })),
    addCueMark,
    moveCueMark,
    setCueTC: (id, timecode) => updateProject(current => ({
      ...current, cueMarks: current.cueMarks.map(mark => mark.id === id ? {...mark,timecode} : mark),
    })),
    updateCueMarkTime: (id, seconds) => {
      if (!Number.isFinite(seconds) || seconds < 0) return
      updateProject(current => ({ ...current, cueMarks: current.cueMarks.map(mark => mark.id === id ? { ...mark, elapsedSeconds: seconds } : mark) }))
    },
    updateCueMarkNote,
    deleteCueMark,
  }

  return (
    <ShowTimerContext.Provider
      value={value}
    >
      {children}
    </ShowTimerContext.Provider>
  )
}

function countActs(
  segments: ShowSegment[],
) {
  return segments.filter(
    (segment) =>
      segment.type === 'act',
  ).length
}

function getNextCueMarkNumber(
  cueMarks: ShowProject['cueMarks'],
) {
  const highestMarkNumber = cueMarks.reduce(
    (highest, cueMark) => {
      const match =
        /^M(\d+)$/.exec(cueMark.label)

      if (!match) {
        return highest
      }

      return Math.max(
        highest,
        Number(match[1]),
      )
    },
    0,
  )

  return highestMarkNumber + 1
}
