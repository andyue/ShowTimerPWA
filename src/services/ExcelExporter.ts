import { readTCSettings } from './TimecodeSettings'
import { optionalTC } from './Mtc25'
import { parseCueTags, parseTagIds } from './CueTags'
import { parseSubTimer } from './SubTimer'
import { sortCueMarks } from './CueMarkOrder'
import { parsePauseRecords } from './PauseValidation'
import type { CueMark } from '../models/CueMark'
import {
  SHOWTIMER_FORMAT_NAME,
  SHOWTIMER_FORMAT_VERSION,
  type ShowProject,
} from '../models/ShowProject'
import type {
  SegmentType,
  ShowSegment,
} from '../models/ShowSegment'
import type { SegmentResult } from '../models/SegmentResult'
import { formatTimerSeconds } from './TimerEngine'

type CsvRow = Array<string | number>

export function downloadProjectCsv(
  project: ShowProject,
) {
  const csv = exportProjectToCsv(project)

  const blob = new Blob(
    [`\uFEFF${csv}`],
    {
      type: 'text/csv;charset=utf-8',
    },
  )

  const objectUrl =
    URL.createObjectURL(blob)

  const downloadLink =
    document.createElement('a')

  const showFileName = sanitizeFileName(
    project.projectName.trim() ||
      'Untitled-Show',
  )

  downloadLink.href = objectUrl
  downloadLink.download =
    `${showFileName}-${formatFileTimestamp(
      new Date(),
    )}.showtimer.csv`

  document.body.appendChild(downloadLink)
  downloadLink.click()
  downloadLink.remove()

  URL.revokeObjectURL(objectUrl)
}

export function exportProjectToCsv(
  project: ShowProject,
) {
  const tc = readTCSettings(project.timecodeSettings)
  const rows: CsvRow[] = [
    ['Show File', project.projectName || 'Untitled Show'],
    ['Exported At', new Date().toISOString()],
    ['Standby TC precall (seconds)', tc.seconds],
    ['GO follow TC', tc.follow ? 'ON' : 'OFF'],
    [],
    ['Segments'],
    [
      'Order',
      'Type',
      'Name',
      'Planned Duration',
      'Planned Seconds',
    ],
    ...project.segments.map((segment) => [
      segment.order + 1,
      segment.type === 'act'
        ? 'Act'
        : 'Intermission',
      segment.name,
      formatTimerSeconds(segment.plannedSeconds),
      segment.plannedSeconds,
    ]),
    [],
    ['Completed Results'],
    [
      'Segment Order',
      'Type',
      'Name',
      'Planned Duration',
      'Elapsed Duration',
      'Elapsed Seconds',
      'Started At',
      'Ended At',
      'Paused Seconds',
      'Total Seconds',
      'Pauses JSON',
    ],
    ...project.results.map((result) => [
      result.segmentOrder + 1,
      result.segmentType === 'act'
        ? 'Act'
        : 'Intermission',
      result.segmentName,
      formatTimerSeconds(result.plannedSeconds),
      formatTimerSeconds(result.elapsedSeconds),
      result.elapsedSeconds,
      result.startedAt,
      result.endedAt,
      result.pausedSeconds ?? 0,
      result.totalSeconds ?? result.elapsedSeconds,
      JSON.stringify(result.pauses ?? []),
    ]),
    [],
    ['Sub Timer'],
    ['Started At', 'Ended At', 'Segment', 'Elapsed Seconds', 'Note', 'State'],
    ...(project.subTimer?.records ?? []).map(record => [
      new Date(record.startedAtMs).toISOString(),
      record.endedAtMs === null ? 'Running' : new Date(record.endedAtMs).toISOString(),
      record.segmentName,
      Math.max(0, ((record.endedAtMs ?? Date.now()) - record.startedAtMs) / 1000),
      record.note,
      '',
    ]),
    ['', '', '', '', '', JSON.stringify(project.subTimer ?? { records: [], reset: true })],
    [],
    ['Cue Tags'],
    ['Definitions'],
    [JSON.stringify(project.cueTags ?? [])],
    [],
    ['Marks'],
    [
      'Label',
      'Segment Order',
      'Type',
      'Segment Name',
      'Time',
      'Elapsed Seconds',
      'Created At',
      'Note',
      'Display Order',
      'Tag IDs',
      'Timecode 25 fps',
    ],
    ...getSortedCueMarks(project).map(
      (cueMark) => [
        cueMark.label,
        cueMark.segmentId ? cueMark.segmentOrder + 1 : '',
        !cueMark.segmentId ? 'Note' : cueMark.segmentType === 'act'
          ? 'Act'
          : 'Intermission',
        cueMark.segmentName,
        cueMark.segmentId ? formatTimerSeconds(cueMark.elapsedSeconds) : '',
        cueMark.segmentId ? cueMark.elapsedSeconds : '',
        cueMark.createdAt,
        cueMark.note,
        cueMark.displayOrder ?? '',
        JSON.stringify(cueMark.tagIds ?? []),
        cueMark.timecode ?? '',
      ],
    ),
  ]

  return rows.map(formatCsvRow).join('\r\n')
}

export async function importProjectFromCsvFile(
  file: File,
) {
  const csv = await file.text()

  return importProjectFromCsv(csv)
}

export function importProjectFromCsv(
  csv: string,
): ShowProject {
  const rows = parseCsvRows(csv).map((row) =>
    row.map((cell) => cell.trim()),
  )

  const metadata = rows.slice(0,rows.findIndex(row=>row[0]==='Segments'))
  const seconds = getMetadataValue(metadata,'Standby TC precall (seconds)')
  const follow = getMetadataValue(metadata,'GO follow TC').toUpperCase()
  const timecodeSettings = readTCSettings({
    seconds: seconds ? Number(seconds) : 45,
    follow: follow === 'ON' ? true : !follow || follow === 'OFF' ? false : null,
  })
  const rowsForSubTimer = rows

  const projectName =
    getMetadataValue(rows, 'Show File') ||
    'Untitled Show'

  const segments = parseSegments(
    getSectionRows(rows, 'Segments'),
  )

  const results = parseResults(
    getSectionRows(
      rows,
      'Completed Results',
    ),
    segments,
  )

  const cueMarks = parseCueMarks(
    getSectionRows(rows, 'Marks'),
    segments,
  )

  if (segments.length === 0 && cueMarks.length === 0) {
    throw new Error(
      'Excel import failed: no Segments data found.',
    )
  }

  const now = new Date().toISOString()

  return {
    format: SHOWTIMER_FORMAT_NAME,
    version: SHOWTIMER_FORMAT_VERSION,
    projectId: crypto.randomUUID(),
    projectName,
    timecodeSettings,
    createdAt: now,
    updatedAt: now,
    segments,
    results,
    cueMarks,
    cueTags: (() => {
      const { dataRows } = getHeaderAndDataRows(getSectionRows(rows, 'Cue Tags'))
      return parseCueTags(dataRows[0]?.[0] ? JSON.parse(dataRows[0][0]) : undefined)
    })(),
    subTimer: (() => {
      const rows = getSectionRows(rowsForSubTimer, 'Sub Timer')
      const { headers, dataRows } = getHeaderAndDataRows(rows)
      const data = dataRows.map(row => getCell(row, headers, 'State')).find(Boolean)
      return data ? parseSubTimer(JSON.parse(data)) : undefined
    })(),
  }
}

function getSortedCueMarks(
  project: ShowProject,
) {
  return sortCueMarks(project.cueMarks)
}

function parseSegments(
  sectionRows: string[][],
): ShowSegment[] {
  const { headers, dataRows } =
    getHeaderAndDataRows(sectionRows)

  return dataRows
    .map<ShowSegment | null>((row, fallbackIndex) => {
      const order =
        parsePositiveInteger(
          getCell(row, headers, 'Order'),
        ) ?? fallbackIndex + 1

      const type = parseSegmentType(
        getCell(row, headers, 'Type'),
      )

      if (!type) {
        return null
      }

      const name =
        getCell(row, headers, 'Name') ||
        (type === 'act'
          ? `Act ${fallbackIndex + 1}`
          : 'Intermission')

      const plannedSeconds =
        parseNonNegativeInteger(
          getCell(
            row,
            headers,
            'Planned Seconds',
          ),
        ) ??
        parseDurationSeconds(
          getCell(
            row,
            headers,
            'Planned Duration',
          ),
        ) ??
        0

      return {
        id: crypto.randomUUID() as string,
        order: order - 1,
        type,
        name,
        plannedSeconds,
      }
    })
    .filter(
      (segment): segment is ShowSegment =>
        segment !== null,
    )
    .sort(
      (first, second) =>
        first.order - second.order,
    )
    .map((segment, index) => ({
      ...segment,
      order: index,
    }))
}

function parseResults(
  sectionRows: string[][],
  segments: ShowSegment[],
): SegmentResult[] {
  const { headers, dataRows } =
    getHeaderAndDataRows(sectionRows)

  return dataRows.flatMap((row) => {
    const segment = getSegmentByOrder(
      segments,
      getCell(row, headers, 'Segment Order'),
    )

    if (!segment) {
      return []
    }

    const elapsedSeconds =
      parseNonNegativeInteger(
        getCell(
          row,
          headers,
          'Elapsed Seconds',
        ),
      ) ??
      parseDurationSeconds(
        getCell(
          row,
          headers,
          'Elapsed Duration',
        ),
      ) ??
      0

    const plannedSeconds =
      parseNonNegativeInteger(
        getCell(
          row,
          headers,
          'Planned Seconds',
        ),
      ) ??
      parseDurationSeconds(
        getCell(
          row,
          headers,
          'Planned Duration',
        ),
      ) ??
      segment.plannedSeconds

    const now = new Date().toISOString()

    return [
      {
        id: crypto.randomUUID(),
        segmentId: segment.id,
        segmentOrder: segment.order,
        segmentName:
          getCell(row, headers, 'Name') ||
          segment.name,
        segmentType:
          parseSegmentType(
            getCell(row, headers, 'Type'),
          ) ?? segment.type,
        plannedSeconds,
        elapsedSeconds,
        pausedSeconds: parseNonNegativeInteger(getCell(row, headers, 'Paused Seconds')) ?? 0,
        totalSeconds: parseNonNegativeInteger(getCell(row, headers, 'Total Seconds')) ?? elapsedSeconds,
        pauses: parsePauseRecords(getCell(row, headers, 'Pauses JSON')),
        startedAt:
          getCell(
            row,
            headers,
            'Started At',
          ) || now,
        endedAt:
          getCell(
            row,
            headers,
            'Ended At',
          ) || now,
      },
    ]
  })
}

function parseCueMarks(
  sectionRows: string[][],
  segments: ShowSegment[],
): CueMark[] {
  const { headers, dataRows } =
    getHeaderAndDataRows(sectionRows)

  return dataRows.flatMap((row) => {
    const standalone = getCell(row, headers, 'Type') === 'Note'
    const segment = standalone ? { id:'', order:0, name:'Note', type:'act' as const } : getSegmentByOrder(
      segments,
      getCell(row, headers, 'Segment Order'),
    )

    if (!segment) {
      return []
    }

    const elapsedSeconds =
      parseNonNegativeInteger(
        getCell(
          row,
          headers,
          'Elapsed Seconds',
        ),
      ) ??
      parseDurationSeconds(
        getCell(row, headers, 'Time'),
      ) ??
      0

    return [
      {
        id: crypto.randomUUID(),
        label:
          getCell(row, headers, 'Label') ||
          'M',
        segmentId: segment.id,
        segmentOrder: segment.order,
        segmentName:
          getCell(
            row,
            headers,
            'Segment Name',
          ) || segment.name,
        segmentType:
          parseSegmentType(
            getCell(row, headers, 'Type'),
          ) ?? segment.type,
        elapsedSeconds,
        timecode: optionalTC(getCell(row, headers, 'Timecode 25 fps')),
        tagIds: parseTagIds(JSON.parse(getCell(row, headers, 'Tag IDs') || '[]')),
        note: getCell(row, headers, 'Note'),
        displayOrder: parseNonNegativeInteger(getCell(row, headers, 'Display Order')) ?? undefined,
        createdAt:
          getCell(
            row,
            headers,
            'Created At',
          ) || new Date().toISOString(),
      },
    ]
  })
}

function parseCsvRows(csv: string) {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let isQuoted = false

  const text = csv.replace(/^\uFEFF/, '')

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    const nextCharacter = text[index + 1]

    if (character === '"') {
      if (isQuoted && nextCharacter === '"') {
        cell += '"'
        index += 1
      } else {
        isQuoted = !isQuoted
      }

      continue
    }

    if (character === ',' && !isQuoted) {
      row.push(cell)
      cell = ''
      continue
    }

    if (
      (character === '\n' ||
        character === '\r') &&
      !isQuoted
    ) {
      if (
        character === '\r' &&
        nextCharacter === '\n'
      ) {
        index += 1
      }

      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      continue
    }

    cell += character
  }

  row.push(cell)
  rows.push(row)

  return rows.filter((currentRow) =>
    currentRow.some(
      (currentCell) =>
        currentCell.trim() !== '',
    ),
  )
}

function getMetadataValue(
  rows: string[][],
  label: string,
) {
  return (
    rows.find((row) => row[0] === label)?.[1] ??
    ''
  )
}

function getSectionRows(
  rows: string[][],
  sectionName: string,
) {
  const startIndex = rows.findIndex(
    (row) => row[0] === sectionName,
  )

  if (startIndex < 0) {
    return []
  }

  const sectionRows: string[][] = []

  for (
    let index = startIndex + 1;
    index < rows.length;
    index += 1
  ) {
    const row = rows[index]

    if (
      row.length === 1 &&
      ['Segments', 'Completed Results', 'Marks', 'Sub Timer', 'Cue Tags'].includes(
        row[0],
      )
    ) {
      break
    }

    sectionRows.push(row)
  }

  return sectionRows
}

function getHeaderAndDataRows(
  rows: string[][],
) {
  if (rows.length === 0) {
    return {
      headers: new Map<string, number>(),
      dataRows: [],
    }
  }

  const headers = new Map<string, number>()

  rows[0].forEach((header, index) => {
    headers.set(header, index)
  })

  return {
    headers,
    dataRows: rows
      .slice(1)
      .filter((row) =>
        row.some((cell) => cell !== ''),
      ),
  }
}

function getCell(
  row: string[],
  headers: Map<string, number>,
  header: string,
) {
  const index = headers.get(header)

  if (index === undefined) {
    return ''
  }

  return row[index] ?? ''
}

function getSegmentByOrder(
  segments: ShowSegment[],
  orderValue: string,
) {
  const order =
    parsePositiveInteger(orderValue)

  if (!order) {
    return null
  }

  return segments[order - 1] ?? null
}

function parseSegmentType(
  value: string,
): SegmentType | null {
  const normalized = value
    .trim()
    .toLowerCase()

  if (normalized === 'act') {
    return 'act'
  }

  if (
    normalized === 'intermission' ||
    normalized === 'break'
  ) {
    return 'intermission'
  }

  return null
}

function parsePositiveInteger(
  value: string,
) {
  const parsed = Number.parseInt(value, 10)

  if (!Number.isFinite(parsed) || parsed < 1) {
    return null
  }

  return parsed
}

function parseNonNegativeInteger(
  value: string,
) {
  const parsed = Number.parseInt(value, 10)

  if (!Number.isFinite(parsed) || parsed < 0) {
    return null
  }

  return parsed
}

function parseDurationSeconds(
  value: string,
) {
  const parts = value
    .split(':')
    .map((part) => Number.parseInt(part, 10))

  if (
    parts.length !== 3 ||
    parts.some(
      (part) =>
        !Number.isFinite(part) || part < 0,
    )
  ) {
    return null
  }

  const [hours, minutes, seconds] = parts

  return (
    hours * 3600 +
    minutes * 60 +
    seconds
  )
}

function formatCsvRow(row: CsvRow) {
  return row
    .map((value) =>
      escapeCsvCell(String(value)),
    )
    .join(',')
}

function escapeCsvCell(value: string) {
  if (
    value.includes(',') ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`
  }

  return value
}

function formatFileTimestamp(date: Date) {
  const year = date.getFullYear()
  const month = String(
    date.getMonth() + 1,
  ).padStart(2, '0')
  const day = String(date.getDate()).padStart(
    2,
    '0',
  )
  const hour = String(date.getHours()).padStart(
    2,
    '0',
  )
  const minute = String(
    date.getMinutes(),
  ).padStart(2, '0')

  return `${year}-${month}-${day}-${hour}${minute}`
}

function sanitizeFileName(value: string) {
  const sanitized = Array.from(value)
    .map((character) => {
      const codePoint =
        character.codePointAt(0) ?? 0

      return codePoint < 32 ||
        '<>:"/\\|?*'.includes(character)
        ? '-'
        : character
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()

  return sanitized || 'Untitled-Show'
}
