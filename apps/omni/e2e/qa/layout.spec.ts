import type { Page } from '@playwright/test';

import { loadQaManifest, persona, type QaDepartment, selectedQaDepartments } from '../support/qa-departments';
import { expect, test } from '../support/qa-fixtures';

// Acceptance checks of the layout on a phone, signed in to a seeded QA department. Nothing here writes to the server.
// Run: E2E_QA_MANIFEST=<qa-departments.json> node scripts/ci/run-playwright.mjs test -c apps/omni/e2e/playwright.config.ts layout --project=qa-unit

const manifest = loadQaManifest();
const departments = manifest ? selectedQaDepartments(manifest) : [];

/** The department with every module on, else any that signs in with a password. */
const department: QaDepartment | undefined = departments.find((each) => each.scenario === 'flags-on') ?? departments.find((each) => each.features.sso !== 'required');
const admin = department ? persona(department, 'admin') : undefined;

const PHONE = { width: 390, height: 844 };

/** The labels wider than the room they have: drawn with an ellipsis. */
const clippedTabLabels = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid$="-tab"] *')].flatMap((element) => {
      const label = element.children.length === 0 ? (element.textContent?.trim() ?? '') : '';

      return label && element.scrollWidth > element.clientWidth + 1 ? [label] : [];
    })
  );

const opensNewCalls = ['responder', 'unit', 'ic', 'dispatch'];

test.describe('layout on a phone', () => {
  test.skip(!department || !admin, 'Set E2E_QA_MANIFEST to a seeded QA server manifest (Core: Docker/qa-departments).');
  test.use({ viewport: PHONE });

  test.beforeEach(async ({ signIn }) => {
    if (!department || !admin) return;
    expect((await signIn(department, admin)).outcome).toBe('signed-in');
  });

  test('a page below a menu entry, opened by its address, has a way back to that entry', async ({ page, appUrl }) => {
    await page.goto(appUrl('/settings/storage-sync'));
    await page.getByTestId('shell-back-button').click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('shell-menu-button')).toBeVisible();
  });

  test('every tab shows its whole label, and no page is wider than the screen', async ({ page, appUrl }) => {
    for (const route of ['/settings', '/contacts']) {
      await page.goto(appUrl(route));
      // BigBoard keeps Contacts out of its menu, so it is a page to go back from there.
      await expect(page.getByTestId('shell-menu-button').or(page.getByTestId('shell-back-button'))).toBeVisible();
      expect(await clippedTabLabels(page), route).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(PHONE.width);
    }
  });

  test('a refused new call shows the first field to fix', async ({ page, appUrl, variantId }) => {
    test.skip(!opensNewCalls.includes(variantId), 'This app creates no calls.');
    await page.goto(appUrl('/call/new'));
    // Nothing is filled in, so the form always refuses: the name is the first thing it asks for, at the top.
    const submit = page.getByTestId('call-form-submit');

    await submit.scrollIntoViewIfNeeded();
    await submit.click();
    await expect(page.getByTestId('call-form-name-error')).toBeInViewport();
  });

  test('a message field takes one line and follows its text up and down', async ({ page, appUrl, variantId }) => {
    test.skip(variantId === 'bigboard', 'BigBoard has no chat.');
    await page.goto(appUrl('/chatbot'));
    const field = page.getByTestId('chat-composer-input');

    await expect(field).toBeVisible();
    expect((await field.boundingBox())?.height).toBeLessThanOrEqual(48);
    await field.fill('one\ntwo\nthree');
    await expect.poll(async () => (await field.boundingBox())?.height).toBeGreaterThan(48);
    await field.fill('one');
    await expect.poll(async () => (await field.boundingBox())?.height).toBeLessThanOrEqual(48);
  });
});
