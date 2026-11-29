// Scan label codes (Industrial ERT G5 M3): the same normalization as Core's ReadinessLabelService.NormalizeCode, so a code
// read on the phone matches the stored one offline (fire watch checkpoints) and resolves online.
import { isLabelCode, LABEL_CODE_LENGTH, normalizeLabelCode, readLabelCode } from '../label-codes';

describe('normalizeLabelCode', () => {
  it('takes the code after the last /r/ of a label URL, in any case, and cuts it at ?, # or /', () => {
    expect(normalizeLabelCode('https://resgrid.example/r/7K3M9QXA2B')).toBe('7K3M9QXA2B');
    expect(normalizeLabelCode('HTTPS://RESGRID.EXAMPLE/R/7K3M9QXA2B')).toBe('7K3M9QXA2B');
    expect(normalizeLabelCode('https://host/r/old/r/7K3M9QXA2B?src=qr#top')).toBe('7K3M9QXA2B');
    expect(normalizeLabelCode('https://host/r/7K3M9QXA2B/extra')).toBe('7K3M9QXA2B');
    expect(normalizeLabelCode('https://host/r/7K3M9QXA2B#x')).toBe('7K3M9QXA2B');
  });

  it('upper-cases, drops dashes and spaces, and reads O as 0 and I or L as 1', () => {
    expect(normalizeLabelCode(' 7k3m-9qxa-2b ')).toBe('7K3M9QXA2B');
    expect(normalizeLabelCode('7K3M 9QXA 2B')).toBe('7K3M9QXA2B');
    expect(normalizeLabelCode('oOiIlL1234')).toBe('0011111234');
  });

  it('returns nothing for empty input or text too long to be a code', () => {
    expect(normalizeLabelCode('')).toBe('');
    expect(normalizeLabelCode(null)).toBe('');
    expect(normalizeLabelCode(undefined)).toBe('');
    expect(normalizeLabelCode('   ')).toBe('');
    expect(normalizeLabelCode('A'.repeat(33))).toBe('');
    expect(normalizeLabelCode('A'.repeat(32))).toBe('A'.repeat(32));
  });
});

describe('isLabelCode / readLabelCode', () => {
  it('accepts exactly 10 Crockford base32 characters', () => {
    expect(LABEL_CODE_LENGTH).toBe(10);
    expect(isLabelCode('7K3M9QXA2B')).toBe(true);
    expect(isLabelCode('7K3M9QXA2')).toBe(false);
    expect(isLabelCode('7K3M9QXA2BC')).toBe(false);
    // U is not in the alphabet (I, L and O never survive normalization).
    expect(isLabelCode('7K3M9QXAUB')).toBe(false);
  });

  it('reads the code a scanned text carries, or null for a product barcode or someone else’s QR', () => {
    expect(readLabelCode('https://resgrid.example/r/7k3m-9qxa-2b')).toBe('7K3M9QXA2B');
    expect(readLabelCode('olio-12345-6')).toBe('0110123456');
    expect(readLabelCode('0123456789012')).toBeNull();
    expect(readLabelCode('https://example.com/menu')).toBeNull();
    expect(readLabelCode('')).toBeNull();
  });
});
