import { ariaStateProps } from '../aria-state';

describe('ariaStateProps', () => {
  it('maps checked on every role, selected on a tab and selected on a button', () => {
    expect(ariaStateProps({ accessibilityRole: 'radio', accessibilityState: { checked: true } })).toEqual({ 'aria-checked': true, 'aria-selected': undefined, 'aria-pressed': undefined });
    expect(ariaStateProps({ role: 'tab', accessibilityState: { selected: true } })).toEqual({ 'aria-checked': undefined, 'aria-selected': true, 'aria-pressed': undefined });
    expect(ariaStateProps({ accessibilityRole: 'button', accessibilityState: { selected: false } })).toEqual({ 'aria-checked': undefined, 'aria-selected': undefined, 'aria-pressed': false });
  });

  it('uses the default role only when none is given', () => {
    expect(ariaStateProps({ accessibilityState: { selected: true } }, 'button')['aria-pressed']).toBe(true);
    expect(ariaStateProps({ accessibilityRole: 'radio', accessibilityState: { selected: true } }, 'button')['aria-pressed']).toBeUndefined();
  });

  it('prefers role over accessibilityRole and lets explicit aria props win', () => {
    expect(ariaStateProps({ role: 'tab', accessibilityRole: 'button', accessibilityState: { selected: true } })).toMatchObject({ 'aria-selected': true, 'aria-pressed': undefined });
    expect(ariaStateProps({ accessibilityRole: 'button', accessibilityState: { selected: true, checked: true }, 'aria-pressed': false, 'aria-checked': false })).toMatchObject({
      'aria-pressed': false,
      'aria-checked': false,
    });
  });

  it('adds nothing without a state', () => {
    expect(ariaStateProps({ accessibilityRole: 'button' })).toEqual({ 'aria-checked': undefined, 'aria-selected': undefined, 'aria-pressed': undefined });
  });
});
