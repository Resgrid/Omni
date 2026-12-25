export {
  ApiError,
  ApiErrorCodes,
  type ApiErrorInit,
  type ApiErrorKind,
  errorBodyString,
  hasProblemType,
  isActionRefusal,
  isApiError,
  isDepartmentLocked,
  isNetworkError,
  isRetryableError,
  NoActiveSessionError,
  problemDetailOf,
  problemTitleOf,
  problemTypeOf,
  ProblemTypes,
  sanitizePath,
  toApiError,
} from './api-error';
export { arrayBufferToBase64, type BinaryResponse, endpointUrl, fetchImageDataUri, type ImageDataUriOptions, requestBinary } from './binary';
export {
  API_CACHE_PREFIX,
  API_CACHE_SCOPE_KEY,
  type ApiCache,
  type ApiCacheEntry,
  type ApiCacheOptions,
  type ApiCacheStore,
  type CacheParams,
  createApiCache,
  createMemoryCacheStore,
  DEFAULT_MAX_CACHE_ENTRIES,
  DEFAULT_STALE_RETENTION_MS,
} from './cache';
export { parseApiUtcDate, parseUtcMs, toApiUtcString } from './dates';
export { type BodyKind, defineEndpoints, type EndpointDefinition, type HttpMethod, pathParamsOf } from './endpoint';
export { type ApiLogger, type AuthRejection, createHttpClient, DEFAULT_TIMEOUT_MS, type HeaderContext, type HttpClient, type HttpClientOptions, type ResgridRequestConfig, type ResgridRequestMeta } from './http-client';

// Advanced Data Protection: what a grant revealed. The exports stay alphabetical across this break.
export { isProtectedRead, markProtectedRead, PROTECTED_GRANT_HEADER, type ProtectedGrantSource, REDACTION_VALUE } from './protected-read';
export {
  type ApiCachePolicy,
  type ApiContext,
  type CachedEndpoint,
  type CachedEndpointConfig,
  cachedRequest,
  type CachedRequestOptions,
  cachedRequestWithSource,
  type CachedResult,
  type CacheSource,
  createApiContext,
  createCachedEndpoint,
  fetchWithCache,
  type FetchWithCacheArgs,
  invalidateEndpoint,
  isEmptyPayload,
  request,
  type RequestArgs,
  type RequestOptions,
  resolveEndpointUrl,
} from './request';
export { isSharedSessionLockedRefresh, type SharedSession401, sharedSession401 } from './shared-session';
export { buildPath, buildQuery, hostOf, isSameOrigin, joinUrl, type PathParamValue, type QueryParams, type QueryPrimitive, type QueryValue } from './url';
export { getV4Status, isV4Failure, isV4NotFound, isV4Success, type UnknownV4Result, unwrapV4Data, type UnwrapV4Options, type V4Envelope, V4FailureError, type V4Result, V4Status } from './v4-result';
