import { describe, expect, it } from 'vitest';

import {
  calculateRegistrationStatus,
  calculateRegistrationStatusAt,
  getTodayInTimeZone,
} from '../src/domain/registration-status.js';

describe('calculateRegistrationStatus', () => {
  it.each([
    ['upcoming', '2026-08-12', '2026-08-20', '2026-08-11', 'upcoming'],
    ['opens today', '2026-08-11', '2026-08-20', '2026-08-11', 'open'],
    ['closes today', '2026-08-01', '2026-08-11', '2026-08-11', 'open'],
    ['one-day period', '2026-08-11', '2026-08-11', '2026-08-11', 'open'],
    ['closed', '2026-08-01', '2026-08-10', '2026-08-11', 'closed'],
    ['missing start', null, '2026-08-20', '2026-08-11', 'unknown'],
    ['missing end', '2026-08-01', null, '2026-08-11', 'unknown'],
    ['invalid day', '2026-02-30', '2026-03-10', '2026-03-01', 'unknown'],
    ['invalid today', '2026-08-01', '2026-08-31', '2026-08-40', 'unknown'],
    ['inverted range', '2026-08-20', '2026-08-10', '2026-08-11', 'unknown'],
  ])('%s', (_caseName, start, end, today, expected) => {
    expect(calculateRegistrationStatus(start, end, today)).toBe(expected);
  });
});

describe('America/Sao_Paulo clock', () => {
  it('uses the local date across the midnight boundary', () => {
    expect(getTodayInTimeZone(new Date('2026-08-12T02:59:59.000Z'))).toBe('2026-08-11');
    expect(getTodayInTimeZone(new Date('2026-08-12T03:00:00.000Z'))).toBe('2026-08-12');
  });

  it('accepts an injected clock instead of the real clock', () => {
    expect(
      calculateRegistrationStatusAt('2026-08-12', '2026-08-20', {
        now: () => new Date('2026-08-12T02:30:00.000Z'),
      }),
    ).toBe('upcoming');
  });
});
