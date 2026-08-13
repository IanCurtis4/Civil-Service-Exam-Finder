import type { RegistrationStatus } from './catalog.js';

export const DEFAULT_REGISTRATION_TIME_ZONE = 'America/Sao_Paulo';

export type Clock = () => Date;

export type RegistrationStatusOptions = {
  now?: Clock;
  timeZone?: string;
};

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function getTodayInTimeZone(now: Date, timeZone = DEFAULT_REGISTRATION_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

export function calculateRegistrationStatus(
  registrationStart: string | null | undefined,
  registrationEnd: string | null | undefined,
  today: string,
): RegistrationStatus {
  if (
    registrationStart === null ||
    registrationStart === undefined ||
    registrationEnd === null ||
    registrationEnd === undefined ||
    !isCalendarDate(registrationStart) ||
    !isCalendarDate(registrationEnd) ||
    !isCalendarDate(today) ||
    registrationStart > registrationEnd
  ) {
    return 'unknown';
  }

  if (registrationStart > today) {
    return 'upcoming';
  }
  if (registrationEnd < today) {
    return 'closed';
  }
  return 'open';
}

export function calculateRegistrationStatusAt(
  registrationStart: string | null | undefined,
  registrationEnd: string | null | undefined,
  options: RegistrationStatusOptions = {},
): RegistrationStatus {
  const now = options.now ?? (() => new Date());
  const timeZone = options.timeZone ?? DEFAULT_REGISTRATION_TIME_ZONE;
  return calculateRegistrationStatus(
    registrationStart,
    registrationEnd,
    getTodayInTimeZone(now(), timeZone),
  );
}
