import { describe, expect, it } from 'vitest';
import { filterEntries, matchesTerms, tokenizeQuery } from '../src/core/filter';
import { ALL_LOG_LEVELS, type FilterState, type LogEntry } from '../src/core/types';

const sampleEntries: LogEntry[] = [
  {
    id: 1,
    timestamp: '12-11 10:00:01.000',
    pid: '100',
    tid: '101',
    level: 'E',
    tag: 'AuthService',
    message: 'Token expired retry failed',
    raw: ''
  },
  {
    id: 2,
    timestamp: '12-11 10:00:02.000',
    pid: '100',
    tid: '102',
    level: 'W',
    tag: 'NetworkClient',
    message: 'Socket timeout on retry',
    raw: ''
  },
  {
    id: 3,
    timestamp: '12-11 10:00:03.000',
    pid: '100',
    tid: '103',
    level: 'I',
    tag: 'AuthMetrics',
    message: 'Login latency 42ms',
    raw: ''
  }
];

function makeFilter(overrides: Partial<FilterState> = {}): FilterState {
  return {
    levels: new Set(ALL_LOG_LEVELS),
    tagQuery: '',
    tagOperator: 'OR',
    messageQuery: '',
    messageOperator: 'OR',
    caseSensitive: false,
    ...overrides
  };
}

describe('tokenizeQuery', () => {
  it('splits spaces, commas, quoted phrases, and -exclude terms', () => {
    expect(tokenizeQuery('AuthService, "network error" -debug')).toEqual({
      include: ['AuthService', 'network error'],
      exclude: ['debug']
    });
  });
});

describe('matchesTerms', () => {
  it('supports OR and AND operators with exclusions', () => {
    expect(matchesTerms('AuthService', 'Auth Net', 'OR', false)).toBe(true);
    expect(matchesTerms('AuthService', 'Auth Service', 'AND', false)).toBe(true);
    expect(matchesTerms('AuthService', 'Auth Network', 'AND', false)).toBe(false);
    expect(matchesTerms('AuthService', 'Auth -Service', 'OR', false)).toBe(false);
  });

  it('respects case sensitivity', () => {
    expect(matchesTerms('AuthService', 'authservice', 'OR', false)).toBe(true);
    expect(matchesTerms('AuthService', 'authservice', 'OR', true)).toBe(false);
  });
});

describe('filterEntries', () => {
  it('filters by log level, Tag AND/OR, and Message AND/OR together', () => {
    const tagOr = filterEntries(
      sampleEntries,
      makeFilter({ tagQuery: 'AuthService NetworkClient', tagOperator: 'OR' })
    );
    expect(tagOr.map((e) => e.id)).toEqual([1, 2]);

    const tagAnd = filterEntries(
      sampleEntries,
      makeFilter({ tagQuery: 'Auth Service', tagOperator: 'AND' })
    );
    expect(tagAnd.map((e) => e.id)).toEqual([1]);

    const msgAnd = filterEntries(
      sampleEntries,
      makeFilter({ messageQuery: 'timeout retry', messageOperator: 'AND' })
    );
    expect(msgAnd.map((e) => e.id)).toEqual([2]);

    const combined = filterEntries(
      sampleEntries,
      makeFilter({
        levels: new Set(['E', 'W']),
        messageQuery: 'retry',
        messageOperator: 'AND',
        tagQuery: 'Auth -Metrics',
        tagOperator: 'AND'
      })
    );
    expect(combined.map((e) => e.id)).toEqual([1]);
  });
});
