/**
 * Deterministic India Standard Time (Asia/Kolkata, UTC+05:30) date utilities.
 * Never relies on the user's browser local timezone for attendance, leave, or payroll dates.
 */

export interface IstDateParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

export function getIstDateParts(date: Date = new Date()): IstDateParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const rawHour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: rawHour === '24' ? '00' : rawHour,
    minute: pick('minute'),
  };
}

/** Current date in IST as YYYY-MM-DD */
export function todayIsoIst(date: Date = new Date()): string {
  const p = getIstDateParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Pure calendar offset on a YYYY-MM-DD string (timezone-independent) */
export function addDaysIsoIst(isoDate: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month, day + deltaDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Current IST time as HH:MM (24h) */
export function nowIstTime(date: Date = new Date()): string {
  const p = getIstDateParts(date);
  return `${p.hour}:${p.minute}`;
}

/** Formatted IST display date, e.g. "Friday, 11 December 2026" */
export function todayDisplayIst(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** Formats a YYYY-MM-DD date string deterministically, e.g. "11 Dec 2026" */
export function formatIsoDateDisplay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11) return isoDate;
  return `${day} ${months[monthIdx]} ${year}`;
}

/** Formats a YYYY-MM-DD date string with weekday, e.g. "Friday, 11 December 2026" */
export function formatIsoDateLong(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(utc);
}

/** Current IST month and year label, e.g. "December 2026" */
export function currentMonthLabelIst(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** Indian Financial Year label (April–March) based on IST date, e.g. "FY 2026–27" */
export function currentFiscalYearLabelIst(date: Date = new Date()): string {
  const p = getIstDateParts(date);
  const year = Number(p.year);
  const month = Number(p.month);
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY ${startYear}–${endShort}`;
}

/** Current IST timestamp label, e.g. "11 Dec 2026, 16:45 IST" */
export function nowIstStamp(date: Date = new Date()): string {
  return `${formatIsoDateDisplay(todayIsoIst(date))}, ${nowIstTime(date)} IST`;
}

/** Validates a strict YYYY-MM-DD real calendar date (rejects e.g. 2026-02-30 or 2026-13-01) */
export function isValidIsoDate(isoDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

/** Validates strict 24-hour HH:mm format (00:00 to 23:59) */
export function isValidTimeHHmm(time: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(time);
}

/** Parses strict 24-hour HH:mm time into minutes since midnight, or null if invalid */
export function parseTimeToMinutes(time: string | null | undefined): number | null {
  if (!time) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Computes worked hours between two valid 24-hour HH:mm timestamps (1-decimal number, 0 if invalid or non-positive) */
export function calculateWorkedHours(checkIn: string | null, checkOut: string | null): number {
  const inMins = parseTimeToMinutes(checkIn);
  const outMins = parseTimeToMinutes(checkOut);
  if (inMins === null || outMins === null) return 0;
  const diff = outMins - inMins;
  if (diff <= 0) return 0;
  return Math.round((diff / 60) * 10) / 10;
}
