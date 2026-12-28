import fs from 'fs';
import path from 'path';

// Pop-ups the app shows by itself, over whatever the member is doing. They are mounted once at the app's root, beside any
// sheet that is open, where iOS can present no second modal: without `aboveEverything` they wait until the sheet closes.
const REPO = path.resolve(__dirname, '../../../..');

const APP_WIDE_POPUPS = [
  'packages/app-shell/src/providers/push-modal-host.tsx',
  'packages/features/src/dashboard/components/call-alerts/call-alert-overlay.tsx',
  'packages/features/src/data-protection/components/step-up-prompt.tsx',
  'packages/features/src/data-protection/components/step-up-sheet.tsx',
  'packages/features/src/dispatcher-desk/components/offer-alert.tsx',
  'packages/features/src/notifications/components/push-notification-modal.tsx',
  'packages/features/src/unit-status/components/route-conflict-dialog.tsx',
];

const MODAL_TAG = /<(?:NativeModal|Modal)\s[^>]*?(?:=>[^>]*?)*>/g;

describe('app-wide pop-ups', () => {
  it.each(APP_WIDE_POPUPS)('%s shows above an open sheet', (file) => {
    const tags = fs.readFileSync(path.join(REPO, file), 'utf8').match(MODAL_TAG) ?? [];

    expect(tags).not.toHaveLength(0);

    for (const tag of tags) expect(tag).toContain('aboveEverything');
  });
});
