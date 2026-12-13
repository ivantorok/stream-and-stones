import { createTranslator, t, type LocaleCode } from './i18n.js';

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
      second: 'numeric',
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

interface CalendarDateTimeParts extends CalendarDateParts {
  readonly seconds: number;
}

function getDateTimeParts(date: Date, options?: TimeFormatOptions): CalendarDateTimeParts {
  const tz = options?.timeZone?.trim();
  if (!tz || tz === DEFAULT_TIME_ZONE) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hours: date.getHours(),
      minutes: date.getMinutes(),
      seconds: date.getSeconds(),
    };
  }

  const fmt = getIanaFormatter(tz);
  const partsArr = fmt.formatToParts(date);

  let year = 0;
  let month = 0;
  let day = 0;
  let hours = 0;
  let minutes = 0;
  let seconds = 0;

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
      case 'second':
        seconds = Number(p.value);
        break;
    }
  }

  return { year, month, day, hours, minutes, seconds };
}

/**
 * Extracts calendar/clock parts from an absolute `Date` in the requested timezone.
 *
 * - `'local'` (default): uses the host's system timezone via `Date` getters.
 * - Any other string: treated as an IANA timezone and resolved via `Intl.DateTimeFormat`.
 */
export function getDateParts(date: Date, options?: TimeFormatOptions): CalendarDateParts {
  const { year, month, day, hours, minutes } = getDateTimeParts(date, options);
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

export function formatHHMMSS(date: Date, options?: TimeFormatOptions): string {
  const parts = getDateTimeParts(date, options);
  return `${pad2(parts.hours)}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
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

const ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;

/**
 * Validates that a timestamp string is a well-formed ISO-8601 date/datetime AND does not rely on
 * V8 calendar rollover or non-standard clock fields (e.g. rejects `"1"`, `"2026-02-30T10:00:00"`,
 * `"2026-04-31T12:00:00"`, and `"2026-05-01T24:00:00"` so local and IANA zones never diverge).
 */
export function isValidIsoTimestamp(raw: string): boolean {
  const trimmed = raw.trim();
  const match = ISO_TIMESTAMP_REGEX.exec(trimmed);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    return false;
  }
  if (match[4] !== undefined && match[5] !== undefined) {
    const hours = Number(match[4]);
    const minutes = Number(match[5]);
    const seconds = match[6] !== undefined ? Number(match[6]) : 0;
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
      return false;
    }
  }
  if (match[8] !== undefined && match[9] !== undefined) {
    const offsetHours = Number(match[8]);
    const offsetMinutes = Number(match[9]);
    if (offsetHours > 23 || offsetMinutes > 59) {
      return false;
    }
  }
  return !Number.isNaN(Date.parse(trimmed));
}

/**
 * Parses a user-entered due time into a local ISO timestamp (`YYYY-MM-DDTHH:mm:00`).
 * Accepts:
 * - Standard delimited time: `HH:MM` or `H:MM` (e.g. `18:00`, `9:05`)
 * - European dot/comma separators: `18.00`, `9,05`
 * - Hour markers with 'h': `18h00`, `18h`, `9h`
 * - Compact 3- or 4-digit military time: `1700` → `17:00`, `0930` → `09:30`, `930` → `09:30`
 * - 12-hour AM/PM notation: `5pm` → `17:00`, `5:30pm` → `17:30`, `9am` → `09:00`, `12am` → `00:00`
 * - Full ISO-like timestamp: `YYYY-MM-DDTHH:mm:00` or `YYYY-MM-DD HH:mm`
 */
export function parseDueInput(
  raw: string,
  referenceDate: Date,
  options?: TimeFormatOptions,
): string {
  const tr = options?.locale ? createTranslator(undefined, options.locale) : t;
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error(tr('error.emptyDue'));
  }

  // 1. 12-hour clock with AM/PM (e.g. 5pm, 5:30pm, 5.30pm, 5,30 pm, 12am, 9am)
  const ampmMatch = trimmed.match(/^(\d{1,2})(?:[:.,hH](\d{2}))?\s*([ap]m)$/i);
  if (ampmMatch && ampmMatch[1] && ampmMatch[3]) {
    const rawHours = Number(ampmMatch[1]);
    const minutes = ampmMatch[2] !== undefined ? Number(ampmMatch[2]) : 0;
    const meridiem = ampmMatch[3].toLowerCase();
    if (rawHours < 1 || rawHours > 12 || minutes < 0 || minutes > 59) {
      throw new Error(tr('error.invalidTime', { input: trimmed }));
    }
    const hours = (rawHours % 12) + (meridiem === 'pm' ? 12 : 0);
    return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours)}:${pad2(minutes)}:00`;
  }

  // 2. Delimited 24-hour time (e.g. 18:00, 9:05, 18.00, 18,00, 18h00, 9h30)
  const delimitedMatch = trimmed.match(/^(\d{1,2})[:.,hH](\d{2})$/);
  if (delimitedMatch && delimitedMatch[1] && delimitedMatch[2]) {
    const hours = Number(delimitedMatch[1]);
    const minutes = Number(delimitedMatch[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      throw new Error(tr('error.invalidTime', { input: trimmed }));
    }
    return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours)}:${pad2(minutes)}:00`;
  }

  // 3. Compact 3- or 4-digit military time (e.g. 1700 -> 17:00, 0930 -> 09:30, 930 -> 09:30)
  const compactMatch = trimmed.match(/^(\d{3,4})$/);
  if (compactMatch && compactMatch[1]) {
    const digits = compactMatch[1];
    const hours = digits.length === 4 ? Number(digits.slice(0, 2)) : Number(digits.slice(0, 1));
    const minutes = digits.length === 4 ? Number(digits.slice(2, 4)) : Number(digits.slice(1, 3));
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      throw new Error(tr('error.invalidTime', { input: trimmed }));
    }
    return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours)}:${pad2(minutes)}:00`;
  }

  // 4. Bare hour with 'h' or 'H' suffix (e.g. 17h, 9h -> 17:00, 09:00)
  const hourSuffixMatch = trimmed.match(/^(\d{1,2})[hH]$/);
  if (hourSuffixMatch && hourSuffixMatch[1]) {
    const hours = Number(hourSuffixMatch[1]);
    if (hours < 0 || hours > 23) {
      throw new Error(tr('error.invalidTime', { input: trimmed }));
    }
    return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours)}:00:00`;
  }

  // 5. Full ISO-like timestamp
  const isoDateTimeMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?$/,
  );
  if (
    !isoDateTimeMatch ||
    !isoDateTimeMatch[1] ||
    !isoDateTimeMatch[2] ||
    !isoDateTimeMatch[3] ||
    !isoDateTimeMatch[4] ||
    !isoDateTimeMatch[5] ||
    Number.isNaN(Date.parse(trimmed))
  ) {
    throw new Error(tr('error.invalidDue', { input: trimmed }));
  }
  const year = Number(isoDateTimeMatch[1]);
  const month = Number(isoDateTimeMatch[2]);
  const day = Number(isoDateTimeMatch[3]);
  const hours = Number(isoDateTimeMatch[4]);
  const minutes = Number(isoDateTimeMatch[5]);
  const seconds = isoDateTimeMatch[6] !== undefined ? Number(isoDateTimeMatch[6]) : 0;
  const offsetHours = isoDateTimeMatch[8] !== undefined ? Number(isoDateTimeMatch[8]) : 0;
  const offsetMinutes = isoDateTimeMatch[9] !== undefined ? Number(isoDateTimeMatch[9]) : 0;
  if (
    !isValidCalendarDate(year, month, day) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59 ||
    offsetHours > 23 ||
    offsetMinutes > 59
  ) {
    throw new Error(tr('error.invalidDue', { input: trimmed }));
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
  const tz = options?.timeZone?.trim();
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

  const normalizedOptions: TimeFormatOptions = { ...options, timeZone: tz };
  const targetWallUtc = Date.UTC(year, month - 1, day, hours, minutes, seconds, ms);
  let instantMs = targetWallUtc;
  const seen = new Set<number>();
  for (let i = 0; i < 4; i++) {
    seen.add(instantMs);
    const parts = getDateParts(new Date(instantMs), normalizedOptions);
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
    const nextMs = instantMs + diff;
    if (seen.has(nextMs)) {
      // Nonexistent DST spring-forward wall times oscillate between pre-gap and post-gap instants;
      // pick the forward instant so positive- and negative-UTC zones shift forward consistently.
      instantMs = Math.max(instantMs, nextMs);
      break;
    }
    instantMs = nextMs;
  }
  return instantMs;
}
