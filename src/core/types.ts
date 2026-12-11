export type LogLevel = 'V' | 'D' | 'I' | 'W' | 'E' | 'F';

export const ALL_LOG_LEVELS: readonly LogLevel[] = ['V', 'D', 'I', 'W', 'E', 'F'];

export interface LogEntry {
  id: number;
  timestamp: string;
  pid: string;
  tid: string;
  level: LogLevel;
  tag: string;
  message: string;
  raw: string;
  isContinuation?: boolean;
}

export type LogicalOperator = 'OR' | 'AND';

export interface FilterState {
  levels: Set<LogLevel>;
  tagQuery: string;
  tagOperator: LogicalOperator;
  messageQuery: string;
  messageOperator: LogicalOperator;
  caseSensitive: boolean;
}

export interface AdbDevice {
  serial: string;
  state: string;
  model: string;
  product: string;
  device: string;
}
