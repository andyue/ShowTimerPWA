import CueTC from '../components/CueTC'
import { useConnections } from '../stores/ConnectionsContext'
import MarkTimeEditor from '../components/MarkTimeEditor'
import ScreenReminderClock from '../components/ScreenReminderClock'
import { useMarkControls } from '../stores/MarkControls'
import WallClock from '../components/WallClock'
import { TagChoices, TagDropdown } from '../components/CueTags'
import { matchesTags, cueRowBackground } from '../services/CueTags'
import { SubTimerControl } from '../components/SubTimer'
import { sortCueMarks } from '../services/CueMarkOrder'
import {
  useEffect,
  useMemo, useState,
  useRef,
} from 'react'

import {
  formatTimerSeconds,
  getDisplaySeconds,
  getRunElapsedSeconds,
} from '../services/TimerEngine'
import { useShowTimerStore } from '../stores/useShowTimerStore'

export default function QMarkPage() {
  const [editTC,setEditTC] = useState(false)
  const { canSendAttention, sendAttention, attentionStatus } = useConnections()
  const {
    project,
    timerRun,
    undo, redo, undoLabel, redoLabel,
    updateCueMarkNote,
    deleteCueMark,
    moveCueMark,
    setCueMarkTags,
    setCueTC, updateCueMarkTime,
  } = useShowTimerStore()

  const {enabled,toggle,add,filter:effectiveFilter,setFilter} = useMarkControls()
  const tags = project.cueTags ?? []

  const currentSegment =
    (timerRun.status === 'running' || timerRun.status === 'paused')
      ? project.segments[
          timerRun.currentSegmentIndex
        ]
      : undefined

  const elapsedSeconds =
    (timerRun.status === 'running' || timerRun.status === 'paused')
      ? getRunElapsedSeconds(
          timerRun,
          timerRun.nowMs,
        )
      : 0

  const displaySeconds =
    (timerRun.status === 'running' || timerRun.status === 'paused')
      ? getDisplaySeconds(
          currentSegment,
          elapsedSeconds,
        )
      : 0

  const sortedCueMarks = useMemo(
    () => sortCueMarks(project.cueMarks),
    [project.cueMarks],
  )

  const newestCueMarkId = useMemo(
    () =>
      project.cueMarks.reduce(
        (newestId, cueMark) => {
          if (!newestId) {
            return cueMark.id
          }

          const newestCueMark =
            project.cueMarks.find(
              (candidate) =>
                candidate.id === newestId,
            )

          if (!newestCueMark) {
            return cueMark.id
          }

          return new Date(
            cueMark.createdAt,
          ).getTime() >
            new Date(
              newestCueMark.createdAt,
            ).getTime()
            ? cueMark.id
            : newestId
        },
        '',
      ),
    [project.cueMarks],
  )

  const newestCueMarkRef =
    useRef<HTMLTableRowElement | null>(null)

  const previousCueMarkCountRef = useRef(
    project.cueMarks.length,
  )

  useEffect(() => {
    if (
      project.cueMarks.length >
      previousCueMarkCountRef.current
    ) {
      newestCueMarkRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      })
    }

    previousCueMarkCountRef.current =
      project.cueMarks.length
  }, [project.cueMarks.length, newestCueMarkId])

  return (
    <section className="page qmark-page">
      <div className="page-content qmark-page-content">
        <div className="history-bar">
          <button type="button" disabled={!undoLabel} onClick={undo} title={undoLabel}>↶ Undo</button>
          <button type="button" disabled={!redoLabel} onClick={redo} title={redoLabel}>↷ Redo</button>
          <small>{undoLabel || (redoLabel && 'Redo · '+redoLabel)}</small>
        </div>
        <div className="mark-filter qmark-top-filter" aria-label="Q Mark filter" title="Selected tags also apply to new Q Marks. All or Untagged creates untagged marks.">
          <span>Show tags</span><TagChoices tags={tags} selected={effectiveFilter} onChange={setFilter} filter />
        </div>
        <div className="qmark-mobile-clock-row">
        {currentSegment ? (
          <section
            className={
              currentSegment.type ===
              'intermission'
                ? 'qmark-mobile-timer-panel qmark-countdown-panel'
                : 'qmark-mobile-timer-panel'
            }
          >
            <span className="segment-meta">
              {currentSegment.type === 'act'
                ? 'Act'
                : 'Intermission'}
            </span>

            <strong>{currentSegment.name}{timerRun.status === 'paused' ? ' · Paused' : ''}</strong>

            <WallClock />
            <ScreenReminderClock className="qmark-live-time">
              {formatTimerSeconds(displaySeconds)}
            </ScreenReminderClock>

            {currentSegment.type ===
              'intermission' && (
              <span className="segment-meta">
                Remaining
              </span>
            )}
          </section>
        ) : (
          <section className="qmark-mobile-timer-panel">
            <span className="segment-meta">
              Timer
            </span>

            <strong>Not Running</strong>

            <WallClock />
            <ScreenReminderClock className="qmark-live-time muted-time">00:00:00</ScreenReminderClock>
          </section>
        )}

        <SubTimerControl />
        </div>

        <div className="qmark-table-frame">
          <table className="qmark-table">
            <thead>
              <tr>
                <th scope="col" className="qmark-order-cell" aria-label="Reorder" />
                <th scope="col">M</th>
                <th scope="col">Time</th>
                <th scope="col">Act</th>
                <th scope="col"><span className="note-heading">Note <button type="button" className="tc-toggle" aria-label="Edit timecodes" aria-pressed={editTC} onClick={()=>setEditTC(!editTC)}>TC</button></span></th>
                <th scope="col" aria-label="Color">Color</th>
                <th scope="col" aria-label="Delete">×</th>
              </tr>
            </thead>

            <tbody>
              {sortedCueMarks.filter(mark => matchesTags(mark, effectiveFilter, tags)).length === 0 ? (
                <tr>
                  <td
                    className="qmark-empty-cell"
                    colSpan={7}
                  >
                    No matching Q Marks.
                  </td>
                </tr>
              ) : (
                sortedCueMarks.map(
                  (cueMark, index) => matchesTags(cueMark, effectiveFilter, tags) && (
                    <tr
                      key={cueMark.id}
                      data-cue-id={cueMark.id}
                      style={{ backgroundImage: cueRowBackground(cueMark, tags) }}
                      ref={
                        cueMark.id ===
                        newestCueMarkId
                          ? newestCueMarkRef
                          : undefined
                      }
                    >
                      <td className="qmark-order-cell">
                        <div className="qmark-order-controls">
                          <button type="button" className="cue-drag-handle" aria-label={`Drag Q${index + 1}`} title="Drag to reorder; use arrow keys when focused"
                            onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); moveCueMark(cueMark.id, event.key === 'ArrowUp' ? 'up' : 'down') } }}
                            onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.dataset.dragging = 'true' }}
                            onPointerMove={event => {
                              if (event.currentTarget.dataset.dragging !== 'true') return
                              const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-cue-id]')
                              document.querySelectorAll('.cue-drop-target').forEach(el => el.classList.remove('cue-drop-target'))
                              row?.classList.add('cue-drop-target')
                              const frame = event.currentTarget.closest('.qmark-table-frame')
                              if (frame) { const rect = frame.getBoundingClientRect(); if (event.clientY > rect.bottom - 40) frame.scrollTop += 15; if (event.clientY < rect.top + 40) frame.scrollTop -= 15 }
                            }}
                            onPointerUp={event => {
                              delete event.currentTarget.dataset.dragging
                              const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-cue-id]')?.dataset.cueId
                              document.querySelectorAll('.cue-drop-target').forEach(el => el.classList.remove('cue-drop-target'))
                              if (target && target !== cueMark.id) moveCueMark(cueMark.id, target)
                            }}
                            onPointerCancel={event => { delete event.currentTarget.dataset.dragging; document.querySelectorAll('.cue-drop-target').forEach(el => el.classList.remove('cue-drop-target')) }}>=</button>
                        </div>
                      </td>
                      <td><button type="button" className="cue-reminder-trigger" disabled={!canSendAttention} title={attentionStatus} aria-label={`Remind viewers of Q${index + 1}`} onClick={() => sendAttention('cue', cueMark.id)}>{index + 1}</button></td>

                      <td className="qmark-table-time">
                        {!cueMark.segmentId && cueMark.segmentName === 'Note' ? '—' : <MarkTimeEditor seconds={cueMark.elapsedSeconds} number={index + 1} onChange={seconds => updateCueMarkTime(cueMark.id, seconds)} />}
                      </td>

                      <td className="qmark-table-act">
                        <span className="qmark-table-act-text">
                          {cueMark.segmentName}
                        </span>
                      </td>

                      <td>
                        <label
                          className="qmark-table-note"
                          data-note={cueMark.note || `Q${index + 1}`}
                          aria-label={`${cueMark.label} note`}
                        >
                          <textarea
                            value={cueMark.note}
                            placeholder={
                              `Q${index + 1}`
                            }
                            rows={1}
                            onKeyDown={event=>{
                              if (enabled && event.key==='Escape' && !event.nativeEvent.isComposing) event.currentTarget.blur()
                            }}
                            onChange={(
                              event,
                            ) =>
                              updateCueMarkNote(
                                cueMark.id,
                                event.target.value,
                              )
                            }
                          />
                        </label>
                        {editTC ? <CueTC number={index+1} value={cueMark.timecode} save={tc=>setCueTC(cueMark.id,tc)} /> : cueMark.timecode && <strong className="cue-stamp">TC {cueMark.timecode}</strong>}
                      </td>

                      <td className="qmark-color-cell">
                        <TagDropdown tags={tags} mark={cueMark} number={index + 1} onChange={ids => setCueMarkTags(cueMark.id, ids)} />
                      </td>
                      <td className="qmark-delete-cell">
                        <button
                          className="danger-button qmark-delete-button"
                          aria-label="Delete" title={`Delete Q${index + 1}`}
                          type="button"
                          onClick={() => {
                            if (window.confirm(`確定要刪除 Q${index + 1} 嗎？此操作無法復原。`)) {
                              deleteCueMark(cueMark.id)
                            }
                          }}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ),
                )
              )}
            </tbody>
          </table>
        </div>
      </div>

      <button type="button" className="mark-hotkey" aria-pressed={enabled}
        title="Space adds one mark outside text fields. Enter toggles this shortcut."
        onClick={event=>{ toggle(); event.currentTarget.blur() }}>Space · {enabled ? 'ON' : 'OFF'}</button>
      <button
        className="primary-button qmark-mark-button"
        type="button"
        aria-keyshortcuts={enabled ? 'Space' : undefined}
        onClick={add}
      >
        Add Mark
      </button>
    </section>
  )
}
