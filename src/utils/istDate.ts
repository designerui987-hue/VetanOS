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

/** Computes worked hours between two HH:MM timestamps (returns 1-decimal number) */
export function calculateWorkedHours(checkIn: string | null, checkOut: string | null): number {
  if (!checkIn || !checkOut) return 0;
  const inMatch = /^(\d{2}):(\d{2})$/.exec(checkIn);
  const outMatch = /^(\d{2}):(\d{2})$/.exec(checkOut);
  if (!inMatch || !outMatch) return 0;
  const inMins = Number(inMatch[1]) * 60 + Number(inMatch[2]);
  const outMins = Number(outMatch[1]) * 60 + Number(outMatch[2]);
  const diff = outMins - inMins;
  if (diff <= 0) return 0.1;
  return Math.round((diff / 60) * 10) / 10;
}
