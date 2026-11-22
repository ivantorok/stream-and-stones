import { t, type LocaleCode } from './i18n.js';

/**
 * Timezone identifier seam for future timezone support.
 * Currently only `'local'` (system local clock) is implemented.
 */
export type TimeZoneId = 'local' | (string & {});

export const DEFAULT_TIME_ZONE: TimeZoneId = 'local';

export interface TimeFormatOptions {
  /** Reserved timezone identifier (`'local'` by default). */
  readonly timeZone?: TimeZoneId;
  /** Reserved locale identifier (`'en'` by default). */
  readonly locale?: LocaleCode;
}

export interface CalendarDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hours: number;
  readonly minutes: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Centralized calendar/clock extraction seam.
 * Currently resolves against the host's local timezone (`'local'`); future timezone
 * implementations can resolve IANA zones in this single function.
 */
export function getDateParts(date: Date, _options?: TimeFormatOptions): CalendarDateParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hours: date.getHours(),
    minutes: date.getMinutes(),
  };
}

export function floorToMinute(date: Date, options?: TimeFormatOptions): Date {
  const parts = getDateParts(date, options);
  return new Date(parts.year, parts.month - 1, parts.day, parts.hours, parts.minutes, 0, 0);
}

export function formatHHMM(date: Date, options?: TimeFormatOptions): string {
  const parts = getDateParts(date, options);
  return `${pad2(parts.hours)}:${pad2(parts.minutes)}`;
}

export function formatLocalIsoDate(date: Date, options?: TimeFormatOptions): string {
  const parts = getDateParts(date, options);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function formatLocalIsoDateTime(date: Date, options?: TimeFormatOptions): string {
  return `${formatLocalIsoDate(date, options)}T${formatHHMM(date, options)}:00`;
}

/**
 * Parses a user-entered due time into a local ISO timestamp (`YYYY-MM-DDTHH:mm:00`).
 * Accepts:
 * - `HH:MM` or `H:MM` (resolved onto `referenceDate`'s calendar day)
 * - Full ISO-like timestamp (e.g. `2026-11-19T18:00:00`)
 */
export function parseDueInput(
  raw: string,
  referenceDate: Date,
  options?: TimeFormatOptions,
): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error(t('error.emptyDue'));
  }

  const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (hhmmMatch) {
    const hours = Number(hhmmMatch[1]);
    const minutes = Number(hhmmMatch[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      throw new Error(t('error.invalidTime', { input: trimmed }));
    }
    return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours)}:${pad2(minutes)}:00`;
  }

  const isoDateTimeMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/,
  );
  if (!isoDateTimeMatch || Number.isNaN(Date.parse(trimmed))) {
    throw new Error(t('error.invalidDue', { input: trimmed }));
  }
  const month = Number(isoDateTimeMatch[2]);
  const day = Number(isoDateTimeMatch[3]);
  const hours = Number(isoDateTimeMatch[4]);
  const minutes = Number(isoDateTimeMatch[5]);
  const seconds = isoDateTimeMatch[6] !== undefined ? Number(isoDateTimeMatch[6]) : 0;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    throw new Error(t('error.invalidDue', { input: trimmed }));
  }
  return trimmed;
}
