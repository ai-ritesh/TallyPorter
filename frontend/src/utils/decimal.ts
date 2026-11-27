const MONEY_PATTERN = /^[0-9]+(\.[0-9]{1,2})?$/;
const SIGNED_MONEY_PATTERN = /^-?[0-9]+(\.[0-9]{1,2})?$/;
const QUANTITY_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;
const SIGNED_QUANTITY_PATTERN = /^-?[0-9]+(\.[0-9]{1,3})?$/;

export function isValidMoney(value: string, allowNegative = false): boolean {
  const trimmed = value.trim();
  return allowNegative ? SIGNED_MONEY_PATTERN.test(trimmed) : MONEY_PATTERN.test(trimmed);
}

export function isValidQuantity(value: string, allowNegative = false): boolean {
  const trimmed = value.trim();
  return allowNegative ? SIGNED_QUANTITY_PATTERN.test(trimmed) : QUANTITY_PATTERN.test(trimmed);
}

/**
 * Parse a decimal string into a BigInt scaled by 10^scale without using binary floats.
 */
export function parseScaledBigInt(raw: string, scale: number): bigint {
  const trimmed = (raw || '0').trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart = '0', fracPart = ''] = unsigned.split('.');
  const cleanInt = intPart.replace(/[^0-9]/g, '') || '0';
  const cleanFrac = fracPart.replace(/[^0-9]/g, '').padEnd(scale, '0').slice(0, scale);
  const combined = BigInt(cleanInt) * (10n ** BigInt(scale)) + BigInt(cleanFrac || '0');
  return negative ? -combined : combined;
}

export function formatScaledBigInt(value: bigint, scale: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const divisor = 10n ** BigInt(scale);
  const intPart = abs / divisor;
  const fracPart = (abs % divisor).toString().padStart(scale, '0');
  return `${negative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

/**
 * Multiply a quantity (scale 3) and unit price/cost (scale 2), rounding half-up to 2 decimal places.
 */
export function multiplyQtyAndMoney(qtyStr: string, moneyStr: string): string {
  if (!isValidQuantity(qtyStr) || !isValidMoney(moneyStr)) {
    return '0.00';
  }
  const qty = parseScaledBigInt(qtyStr, 3);
  const money = parseScaledBigInt(moneyStr, 2);
  // Product has scale 5; round half-up to scale 2 (divide by 1000)
  const product = qty * money;
  const rounded = (product + 500n) / 1000n;
  return formatScaledBigInt(rounded, 2);
}

export function sumMoneyStrings(values: string[]): string {
  let total = 0n;
  for (const val of values) {
    if (isValidMoney(val, true)) {
      total += parseScaledBigInt(val, 2);
    }
  }
  return formatScaledBigInt(total, 2);
}

export function addQuantities(a: string, b: string): string {
  const sum = parseScaledBigInt(a, 3) + parseScaledBigInt(b, 3);
  return formatScaledBigInt(sum, 3);
}

export function subtractQuantities(a: string, b: string): string {
  const diff = parseScaledBigInt(a, 3) - parseScaledBigInt(b, 3);
  return formatScaledBigInt(diff, 3);
}

export function compareQuantities(a: string, b: string): number {
  const diff = parseScaledBigInt(a, 3) - parseScaledBigInt(b, 3);
  if (diff > 0n) return 1;
  if (diff < 0n) return -1;
  return 0;
}

/**
 * Format an integer/decimal string with Indian comma grouping (e.g., 1,48,500.00) without float precision loss.
 */
function formatIndianGrouping(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

export function formatCurrency(raw: string | undefined | null, currency = 'INR'): string {
  if (raw === null || raw === undefined) return 'Unavailable';
  if (!raw || !isValidMoney(raw, true)) {
    return currency === 'INR' ? '₹0.00' : `${currency} 0.00`;
  }
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart = '0', fracPart = ''] = unsigned.split('.');
  const formattedInt = formatIndianGrouping(intPart.replace(/^0+(?=\d)/, '') || '0');
  const formattedFrac = fracPart.padEnd(2, '0').slice(0, 2);
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  return `${negative ? '-' : ''}${symbol}${formattedInt}.${formattedFrac}`;
}

export function formatQuantity(raw: string | undefined | null): string {
  if (!raw || !isValidQuantity(raw, true)) {
    return '0';
  }
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart = '0', fracPart = ''] = unsigned.split('.');
  const cleanFrac = fracPart.replace(/0+$/, '');
  const formattedInt = formatIndianGrouping(intPart.replace(/^0+(?=\d)/, '') || '0');
  return `${negative ? '-' : ''}${formattedInt}${cleanFrac ? `.${cleanFrac}` : ''}`;
}

export function formatDateTimeIST(isoString: string, timezone = 'Asia/Kolkata'): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleString('en-IN');
  }
}

export function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMonthStartDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export function getDaysAgoDateInputValue(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toLocalDateTimeInputValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function localDateTimeInputToIsoWithOffset(localValue: string): string {
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString();
  }
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMinutes = Math.abs(offsetMinutes);
  const offH = String(Math.floor(absMinutes / 60)).padStart(2, '0');
  const offM = String(absMinutes % 60).padStart(2, '0');
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offH}:${offM}`;
}

/** GST on a pre-tax line, rounded half-up to paise. */
export function calculateLineGst(quantity: string, price: string, rate: string): string {
  if (!isValidQuantity(quantity) || !isValidMoney(price) || !isValidMoney(rate)) return '0.00';
  const value = parseScaledBigInt(quantity, 3) * parseScaledBigInt(price, 2) * parseScaledBigInt(rate, 2);
  return formatScaledBigInt((value + 5000000n) / 10000000n, 2);
}

/** Round the sum of unrounded line amounts, matching the server. */
export function sumLineBases(lines: { quantity: string; unit_price: string }[]): string {
  const sum = lines.reduce((total, line) => total + (isValidQuantity(line.quantity) && isValidMoney(line.unit_price) ? parseScaledBigInt(line.quantity, 3) * parseScaledBigInt(line.unit_price, 2) : 0n), 0n);
  return formatScaledBigInt((sum + 500n) / 1000n, 2);
}

export function discountedPrice(price: string, rate: string): string {
  if (!isValidMoney(price) || !isValidMoney(rate)) return '0.00';
  const basis = parseScaledBigInt(rate, 2);
  if (basis > 10000n) return '0.00';
  return formatScaledBigInt((parseScaledBigInt(price, 2) * (10000n - basis) + 5000n) / 10000n, 2);
}
