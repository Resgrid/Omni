/**
 * Resgrid scan labels (Industrial ERT G5 M3 / readiness RDY2): a QR code of `{server}/r/{CODE}`, CODE being 10 characters
 * of Crockford base32 (0-9 and A-Z without I, L, O and U). The same rules as Core's `ReadinessLabelService.NormalizeCode`,
 * so a code read here matches the one the server stores: take what follows the last `/r/` (any case — a QR in alphanumeric
 * mode carries the URL in capitals), cut it at `?`, `#` or `/`, upper-case it, drop `-` and spaces, and read the look-alike
 * letters as digits (O → 0, I and L → 1). Pure, no platform imports: the scanner, the fire watch round and the tests share it.
 */

/** Characters of a label code. */
export const LABEL_CODE_LENGTH = 10;

const LABEL_CODE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** Longest text Core normalizes at all (anything longer resolves to nothing). */
const NORMALIZED_MAX = 32;

/** A scanned text (code or whole URL) as Core normalizes it; '' when there is nothing to read or it is too long. */
export function normalizeLabelCode(value: string | null | undefined): string {
  let text = (value ?? '').trim();

  if (text === '') return '';

  const marker = text.toLowerCase().lastIndexOf('/r/');

  if (marker >= 0) text = text.slice(marker + 3);

  const cut = text.search(/[?#/]/);

  if (cut >= 0) text = text.slice(0, cut);

  const normalized = text.toUpperCase().replace(/[- ]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

  return normalized.length <= NORMALIZED_MAX ? normalized : '';
}

/** Whether `code` (already normalized) is a well-formed label code. */
export const isLabelCode = (code: string): boolean => LABEL_CODE.test(code);

/** The label code a scanned text carries, or null when it is not a Resgrid label (a product barcode, someone else's QR). */
export function readLabelCode(value: string | null | undefined): string | null {
  const code = normalizeLabelCode(value);

  return isLabelCode(code) ? code : null;
}
