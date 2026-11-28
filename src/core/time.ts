import { t, type LocaleCode } from './i18n.js';

/**
 * Timezone identifier: `'local'` uses the host's system clock,
 * any other string is treated as an IANA timezone (e.g. `'America/New_York'`, `'Asia/Tokyo'`).
 */
export type TimeZoneId = 'local' | (string & {});

export const DEFAULT_TIME_ZONE: TimeZoneId = 'local';

export interface TimeFormatOptions {
  /** Timezone identifier — `'local'` (default) or any IANA zone (e.g. `'Europe/Berlin'`). */
  readonly timeZone?: TimeZoneId;
  /** Locale identifier (`'en'` by default). */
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
 * Cache of Intl.DateTimeFormat instances keyed by IANA timezone string.
 * We use `formatToParts` which returns numeric calendar fields in the target zone.
 */
const ianaFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getIanaFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = ianaFormatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    });
    ianaFormatterCache.set(tz, fmt);
  }
  return fmt;
}

export function isValidTimeZone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed === DEFAULT_TIME_ZONE) {
    return true;
  }
  try {
    getIanaFormatter(trimmed);
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts calendar/clock parts from an absolute `Date` in the requested timezone.
 *
 * - `'local'` (default): uses the host's system timezone via `Date` getters.
 * - Any other string: treated as an IANA timezone and resolved via `Intl.DateTimeFormat`.
 */
export function getDateParts(date: Date, options?: TimeFormatOptions): CalendarDateParts {
  const tz = options?.timeZone;
  if (!tz || tz === 'local') {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hours: date.getHours(),
      minutes: date.getMinutes(),
    };
  }

  const fmt = getIanaFormatter(tz);
  const partsArr = fmt.formatToParts(date);

  let year = 0;
  let month = 0;
  let day = 0;
  let hours = 0;
  let minutes = 0;

  for (const p of partsArr) {
    switch (p.type) {
      case 'year':
        year = Number(p.value);
        break;
      case 'month':
        month = Number(p.value);
        break;
      case 'day':
        day = Number(p.value);
        break;
      case 'hour':
        // Intl hour12:false returns 0–23, but midnight can appear as 24 in some engines
        hours = Number(p.value) % 24;
        break;
      case 'minute':
        minutes = Number(p.value);
        break;
    }
  }

  return { year, month, day, hours, minutes };
}

export function floorToMinute(date: Date, _options?: TimeFormatOptions): Date {
  // Floor UTC epoch milliseconds directly to the start of the current minute.
  // All modern IANA and host local timezones have integer-minute UTC offsets,
  // and epoch flooring avoids reconstructing an ambiguous local wall-clock time
  // during DST fall-back (which would jump 1 hour backward).
  const ms = date.getTime();
  return new Date(Math.floor(ms / 60_000) * 60_000);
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

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const verify = new Date(Date.UTC(year, month - 1, day));
  return (
    verify.getUTCFullYear() === year &&
    verify.getUTCMonth() === month - 1 &&
    verify.getUTCDate() === day
  );
}

/**
 * Validates that a timestamp string parses cleanly AND does not rely on V8 calendar rollover
 * (e.g. rejects impossible dates like `2026-02-30T10:00:00` or `2026-04-31T12:00:00`).
 */
export function isValidIsoTimestamp(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || Number.isNaN(Date.parse(trimmed))) {
    return false;
  }
  const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return false;
    }
  }
  return true;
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
  const year = Number(isoDateTimeMatch[1]);
  const month = Number(isoDateTimeMatch[2]);
  const day = Number(isoDateTimeMatch[3]);
  const hours = Number(isoDateTimeMatch[4]);
  const minutes = Number(isoDateTimeMatch[5]);
  const seconds = isoDateTimeMatch[6] !== undefined ? Number(isoDateTimeMatch[6]) : 0;
  if (
    !isValidCalendarDate(year, month, day) ||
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

/**
 * Parses an ISO timestamp into UTC epoch milliseconds, interpreting naive local timestamps
 * (without an explicit `Z` or `±HH:MM` offset) in `options.timeZone` when configured.
 */
export function parseTimestampInTimeZone(
  raw: string,
  options?: TimeFormatOptions,
): number {
  const trimmed = raw.trim();
  if (!isValidIsoTimestamp(trimmed)) {
    return Number.NaN;
  }
  const tz = options?.timeZone;
  if (!tz || tz === DEFAULT_TIME_ZONE) {
    return Date.parse(trimmed);
  }
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    return Date.parse(trimmed);
  }
  const match = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/,
  );
  if (!match) {
    return Date.parse(trimmed);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] !== undefined ? Number(match[6]) : 0;
  const ms = match[7] !== undefined ? Number(match[7].slice(0, 3).padEnd(3, '0')) : 0;
  if (
    !isValidCalendarDate(year, month, day) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return Number.NaN;
  }

  const targetWallUtc = Date.UTC(year, month - 1, day, hours, minutes, seconds, ms);
  let instantMs = targetWallUtc;
  for (let i = 0; i < 3; i++) {
    const parts = getDateParts(new Date(instantMs), options);
    const actualWallUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hours,
      parts.minutes,
      seconds,
      ms,
    );
    const diff = targetWallUtc - actualWallUtc;
    if (diff === 0) {
      break;
    }
    instantMs += diff;
  }
  return instantMs;
}
