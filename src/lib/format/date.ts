/**
 * Business timezone (Asia/Kolkata) & Indian Financial Year (Apr–Mar) helpers.
 * Ledger logic never trusts the client clock.
 */

export const BUSINESS_TIMEZONE = "Asia/Kolkata";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

export function getIstToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function getIstNowIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}+05:30`;
}

export function isValidDateStr(dateStr: string): boolean {
  if (!DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getFinancialYear(dateStr: string = getIstToday()): string {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`Invalid date "${dateStr}"`);
  }
  const [yearStr, monthStr] = dateStr.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);

  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  const startYY = String(startYear % 100).padStart(2, "0");
  const endYY = String(endYear % 100).padStart(2, "0");
  return `FY${startYY}-${endYY}`;
}

export function getMonthDateRange(monthStr: string): {
  startDate: string;
  endDate: string;
  days: string[];
} {
  if (!MONTH_RE.test(monthStr)) {
    throw new Error(`Invalid month "${monthStr}" (expected YYYY-MM)`);
  }
  const [year, month] = monthStr.split("-").map(Number);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month "${monthStr}"`);
  }

  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: string[] = [];
  for (let d = 1; d <= lastDay; d++) {
    days.push(`${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }

  return {
    startDate: days[0],
    endDate: days[days.length - 1],
    days,
  };
}

