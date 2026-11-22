function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function floorToMinute(date: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    0,
    0,
  );
}

export function formatHHMM(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatLocalIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatLocalIsoDateTime(date: Date): string {
  return `${formatLocalIsoDate(date)}T${formatHHMM(date)}:00`;
}

/**
 * Parses a user-entered due time into a Checkpoint v1 local ISO timestamp (`YYYY-MM-DDTHH:mm:00`).
 * Accepts:
 * - `HH:MM` or `H:MM` (resolved onto `referenceDate`'s calendar day)
 * - Full ISO-like timestamp (e.g. `2026-11-19T18:00:00`)
 */
export function parseDueInput(raw: string, referenceDate: Date): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error('Due time cannot be empty. Use HH:MM (e.g. 18:00) or ISO format.');
  }

  const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (hhmmMatch) {
    const hours = Number(hhmmMatch[1]);
    const minutes = Number(hhmmMatch[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      throw new Error(`Invalid time "${trimmed}". Hours must be 00-23 and minutes 00-59.`);
    }
    return `${formatLocalIsoDate(referenceDate)}T${pad2(hours)}:${pad2(minutes)}:00`;
  }

  const isoDateTimeMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/,
  );
  if (!isoDateTimeMatch || Number.isNaN(Date.parse(trimmed))) {
    throw new Error(`Invalid due timestamp "${trimmed}". Use HH:MM (e.g. 18:00) or ISO format.`);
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
    throw new Error(`Invalid due timestamp "${trimmed}". Use HH:MM (e.g. 18:00) or ISO format.`);
  }
  return trimmed;
}
