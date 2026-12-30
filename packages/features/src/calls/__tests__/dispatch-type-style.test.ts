import './test-setup';

import { contrastRatio } from '@resgrid/ui';

import { getDispatchTypeStyle } from '../lib/call-dispatch';

// The unit badge was white on #F59E0B (2.1:1) and the group badge white on #10B981 (2.5:1).
it.each(['User', 'Unit', 'Group', 'Role', 'Something new'])('draws a readable letter on the %s badge', (type) => {
  const style = getDispatchTypeStyle(type);

  expect(contrastRatio(style.textColor, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
});
