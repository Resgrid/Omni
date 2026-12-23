import { normalizeDecimalText, parseDecimalText } from '../decimal-text';

describe('decimal text', () => {
  it.each([
    ['12.5', '12.5'],
    ['12,5', '12.5'],
    [' 7,25 ', '7.25'],
    ['-3,5', '-3.5'],
    ['+4', '4'],
    [',5', '0.5'],
    ['12,', '12'],
    ['12.', '12'],
    ['1.234', '1.234'],
    ['0,125', '0.125'],
    ['1234,567', '1234.567'],
    ['12,50', '12.50'],
  ])('reads %p as %p', (text, expected) => {
    expect(normalizeDecimalText(text)).toBe(expected);
    expect(parseDecimalText(text)).toBe(Number(expected));
  });

  it.each(['', '   ', '.', ',', '-', '12abc', 'abc', '12.5kg', '1e3', '0x10', '1 234', '1,234.5', '1.234,5', '1,2,3', '--5', '5-', 'NaN', 'Infinity', null, undefined])('refuses %p', (text) => {
    expect(normalizeDecimalText(text)).toBeNull();
    expect(parseDecimalText(text)).toBeNull();
  });

  it('never guesses a thousands separator, and reads the comma where the field cannot reach a thousand', () => {
    expect(parseDecimalText('1,234')).toBeNull();
    expect(parseDecimalText('49,283')).toBeNull();
    expect(parseDecimalText('49,283', { largest: 5000 })).toBeNull();
    expect(parseDecimalText('49,283', { largest: 90 })).toBe(49.283);
    expect(parseDecimalText('-122,419', { largest: 180 })).toBe(-122.419);
  });
});
