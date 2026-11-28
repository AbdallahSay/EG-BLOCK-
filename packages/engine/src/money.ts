/**
 * Fixed-point arithmetic for the factory ledger.
 *
 * - Money is held as integer piasters (1 EGP = 100 piasters).
 * - Quantities are held as integer thousandths of the pricing unit
 *   (block/solid: thousandths of a thousand pieces = 1 piece; interlock: 0.001 m²).
 *
 * Every financial value is derived from these integers only; no floating point
 * values are ever stored or summed.
 */

export type Piasters = number;
export type QtyMilli = number;

const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

function normalizeDigits(input: string): string {
  // Accept Arabic-Indic digits and separators typed from an Arabic keyboard.
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٫]/g, '.')
    .replace(/[,٬\s]/g, '');
}

/** Parses a decimal string into an integer scaled by 10^scale, rounding half away from zero. */
export function parseScaled(input: string | number, scale: number): number | null {
  const raw = normalizeDigits(String(input).trim());
  if (raw === '' || !DECIMAL_RE.test(raw)) return null;
  const negative = raw.startsWith('-');
  const [intPart, fracPart = ''] = raw.replace('-', '').split('.');
  const padded = (fracPart + '0'.repeat(scale + 1)).slice(0, scale + 1);
  let value = BigInt(intPart) * 10n ** BigInt(scale) + BigInt(padded.slice(0, scale) || '0');
  if (Number(padded[scale]) >= 5) value += 1n;
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(negative ? -value : value);
}

export const parseMoney = (input: string | number): Piasters | null => parseScaled(input, 2);
export const parseQty = (input: string | number): QtyMilli | null => parseScaled(input, 3);

/** Divides two BigInts rounding half away from zero. */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (d * 2n);
  return negative ? -q : q;
}

/** Value of a quantity at a unit price, rounded to the nearest piaster. */
export function lineValue(qty: QtyMilli, unitPrice: Piasters): Piasters {
  assertInt(qty, 'qty');
  assertInt(unitPrice, 'unitPrice');
  return Number(divRound(BigInt(qty) * BigInt(unitPrice), 1000n));
}

/**
 * Removes VAT from a tax-inclusive amount: gross × 10000 / (10000 + vatBp), rounded to the piaster.
 * vatBp is the VAT rate in basis points (14% = 1400).
 */
export function netOfVat(gross: Piasters, vatBp: number): Piasters {
  assertInt(gross, 'gross');
  assertInt(vatBp, 'vatBp');
  if (vatBp < 0) throw new RangeError('vatBp must not be negative');
  return Number(divRound(BigInt(gross) * 10000n, BigInt(10000 + vatBp)));
}

/** ratio = part / whole expressed in basis points (1% = 100 bp), rounded. */
export function ratioBp(part: number, whole: number): number {
  if (whole === 0) return 0;
  return Number(divRound(BigInt(part) * 10000n, BigInt(whole)));
}

export function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    assertInt(v, 'value');
    total += v;
  }
  if (!Number.isSafeInteger(total)) throw new RangeError('sum overflow');
  return total;
}

function assertInt(v: number, name: string): void {
  if (!Number.isSafeInteger(v)) throw new TypeError(`${name} must be a safe integer, got ${v}`);
}

function formatScaled(value: number, scale: number, minFraction: number): string {
  const negative = value < 0;
  const abs = Math.abs(value);
  const factor = 10 ** scale;
  const intPart = Math.floor(abs / factor);
  let frac = String(abs % factor).padStart(scale, '0');
  while (frac.length > minFraction && frac.endsWith('0')) frac = frac.slice(0, -1);
  const grouped = String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (negative ? '-' : '') + grouped + (frac ? '.' + frac : '');
}

/** 1234567 → "12,345.67" ; whole pounds drop the fraction: 430000 → "4,300". */
export const formatMoney = (p: Piasters): string => formatScaled(p, 2, 0);
export const formatQty = (q: QtyMilli): string => formatScaled(q, 3, 0);
/** 3000 bp → "30%" ; 2875 → "28.75%". */
export const formatBp = (bp: number): string => formatScaled(bp, 2, 0) + '%';
