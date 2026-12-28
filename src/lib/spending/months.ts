import { monthDateRange, type DraftMonth } from '@lib/reports/draftReport';
import type { DateRange } from './types';

// A backstop against endless loops, far above any range a caller should ask for.
const MAX_MONTHS = 1200;

// The YYYY-MM part of a YYYY-MM-DD date.
export const monthKeyOf = (date: string) => date.slice(0, 7);

export const monthKeyOfReport = ({ year, month }: DraftMonth) => monthKeyOf(monthDateRange({ year, month }).gte);

const toMonth = (monthKey: string): DraftMonth => {
  const [year, month] = monthKey.split('-').map(Number);
  return { year, month };
};

// True for a real calendar date written as YYYY-MM-DD.
const isIsoDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
};

// The date itself when it falls in the month; otherwise the month's first day for
// an earlier date, and its last day for a later, blank or malformed one.
export const clampToMonth = (date: string, monthKey: string): string => {
  const { year, month } = toMonth(monthKey);
  const firstDay = `${monthKey}-01`;
  const lastDay = `${monthKey}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
  if (!isIsoDate(date) || date > lastDay) return lastDay;
  return date < firstDay ? firstDay : date;
};

const assertValidRange = ({ startDate, endDate }: DateRange) => {
  for (const date of [startDate, endDate]) {
    if (!isIsoDate(date)) throw new Error(`Invalid date "${date}": expected YYYY-MM-DD`);
  }
  if (startDate > endDate) throw new Error(`Start date ${startDate} is after end date ${endDate}`);
};

// Every calendar month the range touches, as YYYY-MM. Throws on an invalid range.
export const monthKeysInRange = (range: DateRange): string[] => {
  assertValidRange(range);
  const { startDate, endDate } = range;
  const last = monthKeyOf(endDate);
  const keys: string[] = [];
  let key = monthKeyOf(startDate);
  while (key <= last) {
    if (keys.length === MAX_MONTHS) throw new Error(`Date range is too long: over ${MAX_MONTHS} months`);
    keys.push(key);
    key = monthKeyOf(monthDateRange(toMonth(key)).lt);
  }
  return keys;
};

// A `where` fragment matching rows dated in any of the given months.
export const datedInMonths = (monthKeys: string[]) => ({
  OR: monthKeys.map((key) => ({ date: monthDateRange(toMonth(key)) })),
});
