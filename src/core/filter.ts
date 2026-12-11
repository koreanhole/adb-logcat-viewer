import type { FilterState, LogEntry, LogicalOperator } from './types';

export interface ParsedTerms {
  include: string[];
  exclude: string[];
}

/**
 * Splits a query into include and `-exclude` terms, supporting spaces, commas,
 * and double/single-quoted phrases.
 */
export function tokenizeQuery(query: string): ParsedTerms {
  const include: string[] = [];
  const exclude: string[] = [];
  const trimmed = query.trim();
  if (!trimmed) {
    return { include, exclude };
  }

  const tokenRe = /(-?"[^"]+"|-?'[^']+'|[^\s,]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(trimmed)) !== null) {
    let token = match[1];
    const isExclude = token.startsWith('-') && token.length > 1;
    if (isExclude) {
      token = token.slice(1);
    }

    if (
      (token.startsWith('"') && token.endsWith('"') && token.length >= 2) ||
      (token.startsWith("'") && token.endsWith("'") && token.length >= 2)
    ) {
      token = token.slice(1, -1);
    }

    if (!token) continue;

    if (isExclude) {
      exclude.push(token);
    } else {
      include.push(token);
    }
  }

  return { include, exclude };
}

export function matchesTerms(
  text: string,
  query: string,
  operator: LogicalOperator,
  caseSensitive: boolean
): boolean {
  const { include, exclude } = tokenizeQuery(query);
  if (include.length === 0 && exclude.length === 0) {
    return true;
  }

  const haystack = caseSensitive ? text : text.toLowerCase();

  for (const rawTerm of exclude) {
    const needle = caseSensitive ? rawTerm : rawTerm.toLowerCase();
    if (haystack.includes(needle)) {
      return false;
    }
  }

  if (include.length === 0) {
    return true;
  }

  if (operator === 'AND') {
    return include.every((rawTerm) => {
      const needle = caseSensitive ? rawTerm : rawTerm.toLowerCase();
      return haystack.includes(needle);
    });
  }

  return include.some((rawTerm) => {
    const needle = caseSensitive ? rawTerm : rawTerm.toLowerCase();
    return haystack.includes(needle);
  });
}

export function matchesFilter(entry: LogEntry, filter: FilterState): boolean {
  if (!filter.levels.has(entry.level)) {
    return false;
  }
  if (!matchesTerms(entry.tag, filter.tagQuery, filter.tagOperator, filter.caseSensitive)) {
    return false;
  }
  if (!matchesTerms(entry.message, filter.messageQuery, filter.messageOperator, filter.caseSensitive)) {
    return false;
  }
  return true;
}

export function filterEntries(entries: LogEntry[], filter: FilterState): LogEntry[] {
  return entries.filter((entry) => matchesFilter(entry, filter));
}
