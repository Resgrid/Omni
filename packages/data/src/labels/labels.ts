import { resolveLabel } from '@resgrid/api';
import type { LabelResolution } from '@resgrid/models';

import { unwrapItem } from '../core/envelope';
import { type DataError, isConnectivityError, toDataError } from '../core/errors';
import { getDataApiContext } from '../core/runtime';

/**
 * What a scanned label resolves to (Industrial ERT G5 M3): the target, or why not. `not_found` covers an unknown code and
 * one from another department (Core answers both 404 `label_LabelNotFound`); `offline` means the server was not reached, so
 * a label can be tried again; nothing is cached, since a label can be moved to another target or retired at any time.
 */
export type LabelLookup = { kind: 'found'; label: LabelResolution } | { kind: 'not_found' } | { kind: 'offline'; error: DataError } | { kind: 'failed'; error: DataError };

export async function lookUpLabel(code: string): Promise<LabelLookup> {
  try {
    const label = unwrapItem(await resolveLabel(getDataApiContext(), { code }));

    return label?.TargetId ? { kind: 'found', label } : { kind: 'not_found' };
  } catch (cause) {
    const error = toDataError(cause);

    if (error.code === 'not_found' || error.problemType === 'label_LabelNotFound') return { kind: 'not_found' };

    return isConnectivityError(error) ? { kind: 'offline', error } : { kind: 'failed', error };
  }
}
