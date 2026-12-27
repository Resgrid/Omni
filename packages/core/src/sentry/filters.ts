import type { Breadcrumb, ErrorEvent, StackFrame, TransactionEvent } from '@sentry/react-native';

import { isSensitiveKey, sanitizeUrl, scrubText } from '../logging/sanitize';

// Pure Sentry hooks, kept apart from init so they can be tested without the SDK.

const HTTP_CATEGORIES = new Set(['xhr', 'fetch', 'http', 'navigation']);

/**
 * Responder's breadcrumb policy plus URL scrubbing:
 * - console breadcrumbs are dropped everywhere: in development every log would be synced to the native scope, and
 *   in production a stray `console.log` of an API payload would ride along on every event. The logger already
 *   adds sanitized `log` breadcrumbs for warn/error.
 * - request/navigation URLs lose their query string and hash (tokens travel there).
 * - messages lose control characters (SentryCrash rejects them) and inline credentials.
 */
export function sentryBeforeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null;
  const next: Breadcrumb = { ...breadcrumb };
  if (typeof next.message === 'string') next.message = scrubText(next.message);
  if (next.data && HTTP_CATEGORIES.has(next.category ?? '')) {
    const data: Record<string, unknown> = { ...next.data };
    for (const field of ['url', 'from', 'to']) {
      if (typeof data[field] === 'string') data[field] = sanitizeUrl(data[field]);
    }
    next.data = data;
  }
  return next;
}

// Known third-party noise, matched on the exception's type, value and frames.
const MAP_GEOLOCATE_FUNCTIONS = ['_cameraForBounds', 'GeolocateControl', 'fromInvProjectionMatrix'];
const NOISE_MESSAGES = [/^ResizeObserver loop (limit exceeded|completed with undelivered notifications)/];

/**
 * What the SDK's frame rewrite leaves of an address with no file: the page itself, or the `webkit-masked-url://hidden/`
 * Safari puts in place of a browser extension's script. Omni's code always has a file name (`app:///index-<hash>.js`),
 * because the exported HTML has no inline script.
 */
const FILELESS_SCRIPT = 'app:///';
const NATIVE_CODE = '[native code]';

/**
 * True when a script that is not Omni's threw: a browser extension (password managers, translators) or code injected into
 * the page. One frame from any script file keeps the event, so an error that passed through the app is always reported.
 */
const isInjectedScriptError = (frames: StackFrame[]): boolean => {
  const scripted = frames.filter((f) => f.filename && f.filename !== NATIVE_CODE);

  return scripted.length > 0 && scripted.every((f) => f.filename === FILELESS_SCRIPT);
};

/**
 * Unit/IC noise filters. The map library's GeolocateControl throws `TypeError: Cannot read properties of null
 * (reading '3')` from fitBounds when the globe projection matrix is not ready (seen with Mapbox GL JS; MapLibre GL
 * shares the code path); browsers report benign ResizeObserver loop warnings as errors; and the page's global handlers
 * also catch what browser extensions throw.
 */
export function isNoiseEvent(event: ErrorEvent): boolean {
  const values = event.exception?.values;
  if (!values?.length) return false;
  const top = values[values.length - 1];
  const value = top.value ?? '';
  const frames: StackFrame[] = top.stacktrace?.frames ?? [];

  if (NOISE_MESSAGES.some((re) => re.test(value))) return true;

  if (isInjectedScriptError(frames)) return true;

  if (top.type === 'TypeError' && value.includes("Cannot read properties of null (reading '3')")) {
    return frames.some((f) => MAP_GEOLOCATE_FUNCTIONS.some((name) => f.function?.includes(name)));
  }
  return false;
}

/** Drops noise and, on web, tags the user agent (Dispatch). Request bodies and cookies never leave the device. */
export function sentryBeforeSend(event: ErrorEvent, platformOS: string): ErrorEvent | null {
  if (isNoiseEvent(event)) return null;
  const next: ErrorEvent = { ...event };
  if (next.request) {
    const { data: _data, cookies: _cookies, ...request } = next.request;
    next.request = { ...request, url: sanitizeUrl(request.url), query_string: undefined };
  }
  if (platformOS === 'web') {
    next.tags = { ...next.tags, user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown' };
  }
  return next;
}

/** The query string or fragment of an address inside other text, as in a request span's "GET https://host/path?token=…". */
const ADDRESS_QUERY = /(\/[^\s?#]*)[?#]\S*/g;

const scrubSpanText = (text: string): string => scrubText(text).replace(ADDRESS_QUERY, '$1');

/** Span attributes that hold nothing but a query string or a fragment (OpenTelemetry names). */
const QUERY_ATTRIBUTES = new Set(['http.query', 'url.query', 'http.fragment', 'url.fragment']);

/** Span attributes without credentials: tokens, one-time codes and signed links travel in request addresses. */
const scrubSpanData = <T>(data: Record<string, T>): Record<string, T | string> =>
  Object.fromEntries(
    Object.entries(data)
      .filter(([name]) => !QUERY_ATTRIBUTES.has(name) && !isSensitiveKey(name))
      .map(([name, value]) => [name, Object.is(String(value), value) ? scrubSpanText(String(value)) : value])
  );

/**
 * Navigation transactions without a route produce "fallback timestamp" errors (U/I/D). Responder ran this check
 * in beforeSend, where transactions never arrive, so it never applied there. What is sent has the same scrubbing as an
 * error: every request a transaction timed is a span that carries the full address.
 */
export function sentryBeforeSendTransaction(event: TransactionEvent): TransactionEvent | null {
  const trace = event.contexts?.trace;
  if (trace?.op === 'navigation' && !trace.data?.route) return null;

  const next: TransactionEvent = { ...event };

  if (event.transaction) next.transaction = scrubSpanText(event.transaction);

  if (event.request) {
    const { data: _data, cookies: _cookies, query_string: _query, ...request } = event.request;
    next.request = { ...request, url: sanitizeUrl(request.url) };
  }

  if (trace?.data) next.contexts = { ...event.contexts, trace: { ...trace, data: scrubSpanData(trace.data) } };

  if (event.spans) {
    next.spans = event.spans.map((span) => ({ ...span, description: span.description ? scrubSpanText(span.description) : span.description, data: scrubSpanData(span.data ?? {}) }));
  }

  return next;
}
