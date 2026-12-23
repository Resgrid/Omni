export interface DecimalTextOptions {
  /**
   * The largest magnitude the field can hold. Below 1000 a comma can only be a decimal comma, so "49,283" (a latitude) is
   * read. Without it that text is refused, because it could as well be 49283 typed with a thousands separator.
   */
  largest?: number;
}

const DECIMAL = /^([+-]?)(\d*)(?:([.,])(\d*))?$/;

const THOUSAND = 1000;

/**
 * Typed text as the invariant decimal text the server parses ("12,5" → "12.5"), or null when it is not one plain number.
 * One comma or point is the decimal separator: several languages' number pads offer only the comma. Trailing text, a second
 * separator and spaces inside are refused, and a thousands separator is never guessed: "1,234" is refused (see `largest`).
 */
export function normalizeDecimalText(text: string | null | undefined, options: DecimalTextOptions = {}): string | null {
  const match = DECIMAL.exec(text?.trim() ?? '');

  if (!match) return null;
  const sign = match[1] === '-' ? '-' : '';
  const whole = match[2] ?? '';
  const separator = match[3];
  const fraction = match[4] ?? '';

  if (!whole && !fraction) return null;
  const mayBeThousands = separator === ',' && fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole);

  if (mayBeThousands && !(options.largest !== undefined && options.largest < THOUSAND)) return null;

  return `${sign}${whole || '0'}${fraction ? `.${fraction}` : ''}`;
}

/** Typed text as a number (see `normalizeDecimalText`), or null when it is not one plain number. */
export function parseDecimalText(text: string | null | undefined, options?: DecimalTextOptions): number | null {
  const normalized = normalizeDecimalText(text, options);

  return normalized === null ? null : Number(normalized);
}
