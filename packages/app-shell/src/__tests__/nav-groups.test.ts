import path from 'node:path';

import { flagsOf, type NavRegistry } from '../nav/define-nav';

// nav.ts reaches the sign-in screens' language list, which needs the real language constants (jest.setup mocks i18n).
jest.mock('@resgrid/i18n', () => jest.requireActual('@resgrid/i18n'));

const OMNI = path.resolve(__dirname, '..', '..', '..', '..', 'apps', 'omni');

const loadNav = (variant: string): NavRegistry => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const module: { nav: NavRegistry } = require(path.join(OMNI, 'variants', variant, 'nav'));

  return module.nav;
};

describe("Responder's menu groups", () => {
  const nav = loadNav('responder');
  const menu = nav.entries.filter((entry) => entry.placement !== 'hidden');

  it('keeps only the daily entries at the top level (a new module joins a group)', () => {
    expect(menu.filter((entry) => entry.group === undefined).map((entry) => entry.id)).toEqual(['home', 'messages', 'chat', 'calendar', 'weather-alerts', 'settings']);
  });

  it('lists every Shifts and Workforce entry under Shifts', () => {
    const workforce = menu.filter((entry) => entry.requiresModule === 'shifts' || flagsOf(entry).some((flag) => /^(Shifts|Workforce)\./.test(flag)));

    expect(workforce.length).toBeGreaterThan(10);
    expect(workforce.filter((entry) => entry.group !== 'shifts').map((entry) => entry.id)).toEqual([]);
  });

  it('keeps the entries of a group together, so it does not move with the ones available', () => {
    const order = menu.map((entry) => entry.group ?? entry.id);
    const runs = order.filter((group, index) => group !== order[index - 1]);

    expect(runs).toEqual([...new Set(order)]);
    expect(nav.groups.every((group) => order.includes(group.id))).toBe(true);
  });
});
