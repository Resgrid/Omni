import { ApiError } from '@resgrid/api';

import { classifyDataWriteError } from '../outbox';

describe('classifyDataWriteError', () => {
  it('tells a write that got no answer in time from a lost connection', () => {
    expect(classifyDataWriteError(new ApiError({ kind: 'timeout' }))).toBe('timeout');
    expect(classifyDataWriteError(new ApiError({ kind: 'network' }))).toBe('network');
    // Aborted by the app itself (sign-out, a newer request): says nothing about this write.
    expect(classifyDataWriteError(new ApiError({ kind: 'canceled' }))).toBe('network');
  });
});
