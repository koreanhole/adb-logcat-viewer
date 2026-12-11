import type { LogEntry, LogLevel } from './types';

// threadtime: "12-11 10:00:19.123  1234  5678 D AuthService: Token refreshed"
// or with year: "2026-12-11 10:00:19.123  1234  5678 D AuthService: Token refreshed"
const THREADTIME_RE =
  /^((?:\d{4}-)?\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3,6})\s+(\d+)\s+(\d+)\s+([VDIWEFA])\s+(.*?):\s?(.*)$/;

// time: "12-11 10:00:19.123 D/AuthService( 1234): Token refreshed"
const TIME_RE =
  /^((?:\d{4}-)?\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3,6})\s+([VDIWEFA])\/(.*?)\(\s*(\d+)\):\s?(.*)$/;

// brief: "D/AuthService( 1234): Token refreshed"
const BRIEF_RE = /^([VDIWEFA])\/(.*?)\(\s*(\d+)\):\s?(.*)$/;

const HEADER_RE = /^-{5,}\s+beginning of\s+/i;

function normalizeLevel(rawLevel: string): LogLevel {
  if (rawLevel === 'A') return 'F';
  if (
    rawLevel === 'V' ||
    rawLevel === 'D' ||
    rawLevel === 'I' ||
    rawLevel === 'W' ||
    rawLevel === 'E' ||
    rawLevel === 'F'
  ) {
    return rawLevel;
  }
  return 'I';
}

export function parseLogLine(line: string, id: number, prevEntry?: LogEntry): LogEntry | null {
  const trimmedEnd = line.replace(/\r$/, '');
  if (!trimmedEnd.trim()) {
    return null;
  }

  if (HEADER_RE.test(trimmedEnd)) {
    return {
      id,
      timestamp: '',
      pid: '',
      tid: '',
      level: 'I',
      tag: 'logcat',
      message: trimmedEnd,
      raw: trimmedEnd
    };
  }

  let match = THREADTIME_RE.exec(trimmedEnd);
  if (match) {
    return {
      id,
      timestamp: match[1],
      pid: match[2],
      tid: match[3],
      level: normalizeLevel(match[4]),
      tag: match[5].trim() || '(no tag)',
      message: match[6],
      raw: trimmedEnd
    };
  }

  match = TIME_RE.exec(trimmedEnd);
  if (match) {
    return {
      id,
      timestamp: match[1],
      pid: match[4],
      tid: '',
      level: normalizeLevel(match[2]),
      tag: match[3].trim() || '(no tag)',
      message: match[5],
      raw: trimmedEnd
    };
  }

  match = BRIEF_RE.exec(trimmedEnd);
  if (match) {
    return {
      id,
      timestamp: '',
      pid: match[3],
      tid: '',
      level: normalizeLevel(match[1]),
      tag: match[2].trim() || '(no tag)',
      message: match[4],
      raw: trimmedEnd
    };
  }

  // Continuation / stack trace line or unstructured text
  if (prevEntry) {
    return {
      id,
      timestamp: prevEntry.timestamp,
      pid: prevEntry.pid,
      tid: prevEntry.tid,
      level: prevEntry.level,
      tag: prevEntry.tag,
      message: trimmedEnd,
      raw: trimmedEnd,
      isContinuation: true
    };
  }

  return {
    id,
    timestamp: '',
    pid: '',
    tid: '',
    level: 'I',
    tag: 'raw',
    message: trimmedEnd,
    raw: trimmedEnd
  };
}

export function parseLogText(text: string, startId = 1): LogEntry[] {
  const entries: LogEntry[] = [];
  const lines = text.split(/\r?\n/);
  let nextId = startId;
  let prev: LogEntry | undefined;

  for (const line of lines) {
    const parsed = parseLogLine(line, nextId, prev);
    if (parsed) {
      entries.push(parsed);
      prev = parsed;
      nextId += 1;
    }
  }

  return entries;
}
