/**
 * Exact decimal math helpers for MILKFLOW.
 * Money: integer paise (1 INR = 100 paise, numeric(12,2) equivalent).
 * Quantity: integer milli-units (1 unit = 1000 milli, numeric(12,3) equivalent).
 * Never uses floating-point arithmetic for ledger calculations.
 */

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

function parseScaledInt(input: string | number, scaleDigits: number, label: string): number {
  const raw = typeof input === "number" ? String(input) : input.trim();
  if (!raw) {
    throw new Error(`${label} cannot be empty`);
  }

  const match = DECIMAL_RE.exec(raw);
  if (!match) {
    throw new Error(`Invalid ${label} value: "${raw}"`);
  }

  const sign = match[1] ? -1 : 1;
  const whole = match[2];
  const fracRaw = match[3] ?? "";

  if (fracRaw.length > scaleDigits) {
    const extra = fracRaw.slice(scaleDigits);
    if (!/^0+$/.test(extra)) {
      throw new Error(`${label} supports at most ${scaleDigits} decimal places (got "${raw}")`);
    }
  }

  const fracPadded = fracRaw.slice(0, scaleDigits).padEnd(scaleDigits, "0");
  const combined = BigInt(whole) * BigInt(10 ** scaleDigits) + BigInt(fracPadded);
  const signed = BigInt(sign) * combined;

  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error(`${label} out of safe integer range`);
  }

  return Number(signed);
}

function formatScaledInt(value: number, scaleDigits: number): string {
  const neg = value < 0;
  const abs = Math.abs(Math.trunc(value));
  const factor = 10 ** scaleDigits;
  const whole = Math.floor(abs / factor);
  const frac = String(abs % factor).padStart(scaleDigits, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

export function parsePaise(input: string | number): number {
  return parseScaledInt(input, 2, "money amount");
}

export function formatPaise(paise: number): string {
  return formatScaledInt(paise, 2);
}

export function formatINR(paise: number): string {
  const neg = paise < 0;
  const absPaise = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = String(absPaise % 100).padStart(2, "0");
  const grouped = new Intl.NumberFormat("en-IN").format(rupees);
  return `${neg ? "-" : ""}₹${grouped}.${remPaise}`;
}

export function parseQtyMilli(input: string | number): number {
  return parseScaledInt(input, 3, "quantity");
}

export function formatQty(milli: number): string {
  return formatScaledInt(milli, 3);
}

/**
 * Exact (qtyMilli / 1000) * ratePaise using BigInt half-up rounding to integer paise.
 */
export function multiplyQtyByRatePaise(qtyMilli: number, ratePaise: number): number {
  const prod = BigInt(Math.trunc(qtyMilli)) * BigInt(Math.trunc(ratePaise));
  const sign = prod < 0n ? -1n : 1n;
  const absProd = prod < 0n ? -prod : prod;
  const rounded = (absProd + 500n) / 1000n;
  return Number(sign * rounded);
}

/**
 * Exact weighted average unit cost (paise per 1.000 unit) using BigInt half-up rounding.
 */
export function divideValuePaiseByQtyMilli(totalValuePaise: number, qtyMilli: number): number {
  if (qtyMilli <= 0) return 0;
  const num = BigInt(Math.trunc(totalValuePaise)) * 1000n;
  const den = BigInt(Math.trunc(qtyMilli));
  const sign = num < 0n ? -1n : 1n;
  const absNum = num < 0n ? -num : num;
  const rounded = (absNum + den / 2n) / den;
  return Number(sign * rounded);
}

