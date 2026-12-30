import { fitTextHeight, type TextHeightNode } from '../hooks/use-text-height.web';

const LINE = 20;
const PADDING = 16;

/** A <textarea> as a browser lays it out: its scroll height is its text's, but never less than its own height. */
class FakeTextarea implements TextHeightNode {
  readonly style = { height: '' };
  readonly offsetHeight = 0;
  /** The frame's height each time the field was measured. */
  readonly frameHeights: string[] = [];
  readonly parentElement = { style: { height: '' }, offsetHeight: 98, scrollHeight: 98, parentElement: null };
  lines = 1;

  get scrollHeight(): number {
    this.frameHeights.push(this.parentElement.style.height);

    return Math.max(Number.parseInt(this.style.height, 10) || 0, this.lines * LINE + PADDING);
  }
}

describe('fitTextHeight', () => {
  it('follows the text down as well as up', () => {
    const field = new FakeTextarea();

    field.lines = 4;
    fitTextHeight(field);
    expect(field.style.height).toBe('96px');

    field.lines = 1;
    fitTextHeight(field);
    expect(field.style.height).toBe('36px');
  });

  it('holds the frame still while it measures, then lets it follow the field', () => {
    const field = new FakeTextarea();

    fitTextHeight(field);
    expect(field.frameHeights).toEqual(['98px']);
    expect(field.parentElement.style.height).toBe('');
  });
});
