import type { LabelResolutionResult } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 scan labels (Industrial ERT G5 M3 / RDY2, core and free): resolves a scanned code, or the whole `/r/{code}` URL, to
 * its target. An unknown code, or one from another department, answers 404 ProblemDetails `label_LabelNotFound`. The contract
 * test checks the entry against Swagger.
 */
export const labelsEndpoints = defineEndpoints('labels', {
  resolveLabel: { method: 'GET', path: '/Labels/Resolve', query: ['code'] },
});

/** `GET Labels/Resolve?code=`. */
export const resolveLabel = (ctx: ApiContext, params: { code: string }, options?: RequestOptions): Promise<LabelResolutionResult> => request<LabelResolutionResult>(ctx, labelsEndpoints.resolveLabel, { params }, options);
