import type { Breadcrumb, ErrorEvent, TransactionEvent } from '@sentry/react-native';

import { isNoiseEvent, sentryBeforeBreadcrumb, sentryBeforeSend, sentryBeforeSendTransaction } from '../filters';

const errorEvent = (partial: Partial<ErrorEvent>): ErrorEvent => ({ type: undefined, ...partial }) as ErrorEvent;

describe('sentryBeforeBreadcrumb (Responder)', () => {
  it('drops console breadcrumbs', () => {
    expect(sentryBeforeBreadcrumb({ category: 'console', message: 'API payload {...}' })).toBeNull();
  });

  it('strips query strings from request and navigation URLs', () => {
    const crumb: Breadcrumb = { category: 'xhr', data: { url: 'https://api.resgrid.com/api/v4/Calls/GetCall?callId=1&access_token=abc', method: 'GET', status_code: 200 } };
    expect(sentryBeforeBreadcrumb(crumb)?.data).toEqual({ url: 'https://api.resgrid.com/api/v4/Calls/GetCall', method: 'GET', status_code: 200 });
    expect(sentryBeforeBreadcrumb({ category: 'navigation', data: { from: '/a?x=1', to: '/b#y' } })?.data).toEqual({ from: '/a', to: '/b' });
  });

  it('removes control characters and inline credentials from messages', () => {
    expect(sentryBeforeBreadcrumb({ category: 'log', message: '\u001b[33mBearer abc.def\u001b[0m' })?.message).toBe('Bearer [REDACTED]');
  });

  it('passes other breadcrumbs through', () => {
    const crumb: Breadcrumb = { category: 'ui.click', message: 'button' };
    expect(sentryBeforeBreadcrumb(crumb)).toEqual(crumb);
  });
});

describe('sentryBeforeSend (Unit/IC noise filters + Dispatch web tag)', () => {
  const mapError = errorEvent({
    exception: {
      values: [{ type: 'TypeError', value: "Cannot read properties of null (reading '3')", stacktrace: { frames: [{ function: 'GeolocateControl._onSuccess' }, { function: 'Map._cameraForBoundsOnGlobe' }] } }],
    },
  });

  it('drops the map GeolocateControl projection-matrix error', () => {
    expect(isNoiseEvent(mapError)).toBe(true);
    expect(sentryBeforeSend(mapError, 'web')).toBeNull();
  });

  it('keeps the same TypeError from app code', () => {
    const appError = errorEvent({ exception: { values: [{ type: 'TypeError', value: "Cannot read properties of null (reading '3')", stacktrace: { frames: [{ function: 'renderCallList' }] } }] } });
    expect(sentryBeforeSend(appError, 'ios')).not.toBeNull();
  });

  it('drops benign ResizeObserver loop errors', () => {
    expect(sentryBeforeSend(errorEvent({ exception: { values: [{ type: 'Error', value: 'ResizeObserver loop completed with undelivered notifications.' }] } }), 'web')).toBeNull();
  });

  describe('scripts injected into the page (browser extensions)', () => {
    // As Safari reports it once the SDK has rewritten the frames (Dispatch, Sentry issue 3878): `webkit-masked-url://hidden/` → `app:///`.
    const extensionFrames = [
      { function: 'fulfilled', filename: 'app:///', lineno: 6810, colno: 62 },
      { function: '?', filename: 'app:///', lineno: 7105, colno: 42 },
      { function: 'insertBefore', filename: '[native code]' },
    ];

    const notFound = (frames: { function: string; filename?: string }[]): ErrorEvent =>
      errorEvent({ exception: { values: [{ type: 'NotFoundError', value: 'The object can not be found here.', stacktrace: { frames } }] } });

    it('drops an error whose whole stack is outside the app', () => {
      expect(sentryBeforeSend(notFound(extensionFrames), 'web')).toBeNull();
    });

    it('keeps the same error when any frame comes from the app bundle', () => {
      expect(sentryBeforeSend(notFound([{ function: 'commitPlacement', filename: 'app:///index-f517b0ab.js' }, ...extensionFrames]), 'web')).not.toBeNull();
    });

    it('keeps errors with no usable frame, and native bundle errors', () => {
      expect(sentryBeforeSend(notFound([]), 'web')).not.toBeNull();
      expect(sentryBeforeSend(notFound([{ function: 'insertBefore', filename: '[native code]' }]), 'web')).not.toBeNull();
      expect(sentryBeforeSend(notFound([{ function: 'render', filename: 'app:///main.jsbundle' }]), 'ios')).not.toBeNull();
    });
  });

  it('removes request bodies, cookies and query strings', () => {
    const event = errorEvent({ request: { url: 'https://app/x?token=1', data: 'password=hunter2', cookies: { a: 'b' }, query_string: 'token=1', method: 'POST' } });
    const sent = sentryBeforeSend(event, 'ios');
    expect(sent?.request).toEqual({ url: 'https://app/x', method: 'POST', query_string: undefined });
    expect(JSON.stringify(sent)).not.toContain('hunter2');
  });

  it('tags the user agent on web only', () => {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'TestAgent/1.0' }, configurable: true, writable: true });
    expect(sentryBeforeSend(errorEvent({ tags: { a: '1' } }), 'web')?.tags).toEqual({ a: '1', user_agent: 'TestAgent/1.0' });
    expect(sentryBeforeSend(errorEvent({ tags: { a: '1' } }), 'android')?.tags).toEqual({ a: '1' });
  });
});

describe('sentryBeforeSendTransaction (U/I/D)', () => {
  const tx = (trace: Record<string, unknown>): TransactionEvent => ({ type: 'transaction', contexts: { trace } }) as unknown as TransactionEvent;

  it('drops navigation transactions without a route', () => {
    expect(sentryBeforeSendTransaction(tx({ op: 'navigation', data: {} }))).toBeNull();
  });

  it('keeps navigation transactions with a route and other transactions', () => {
    expect(sentryBeforeSendTransaction(tx({ op: 'navigation', data: { route: '/calls' } }))).not.toBeNull();
    expect(sentryBeforeSendTransaction(tx({ op: 'http.client' }))).not.toBeNull();
  });

  it('keeps a transaction whose span came without data', () => {
    // SAFETY: the type promises `data`; a span from the native SDK may still lack it.
    const span = { span_id: '1', trace_id: 't', start_timestamp: 1, description: 'custom' } as NonNullable<TransactionEvent['spans']>[number];

    expect(sentryBeforeSendTransaction({ type: 'transaction', spans: [span] })?.spans?.[0]).toMatchObject({ description: 'custom', data: {} });
  });

  it('sends no credential from a request address, in the spans, the trace or the page address', () => {
    const address = 'https://api.resgrid.com/hub?access_token=hunter2&callId=1#code=hunter2';

    const event: TransactionEvent = {
      type: 'transaction',
      transaction: '/login?code=hunter2',
      request: { url: address, query_string: 'code=hunter2', cookies: { a: 'hunter2' }, headers: { 'User-Agent': 'Test' } },
      contexts: { trace: { trace_id: 't', span_id: 's', op: 'pageload', data: { url: address, 'sentry.source': 'url' } } },
      spans: [
        {
          span_id: '1',
          trace_id: 't',
          start_timestamp: 1,
          op: 'http.client',
          description: `GET ${address}`,
          data: { url: address, 'http.url': address, 'http.query': '?access_token=hunter2', 'http.fragment': '#code=hunter2', 'http.request.header.authorization': 'Bearer hunter2', 'http.response.status_code': 200 },
        },
        { span_id: '2', trace_id: 't', start_timestamp: 1, description: 'Home mount', data: {} },
      ],
    };

    const sent = sentryBeforeSendTransaction(event);
    expect(JSON.stringify(sent)).not.toContain('hunter2');
    expect(sent?.spans?.[0]).toMatchObject({ description: 'GET https://api.resgrid.com/hub', data: { url: 'https://api.resgrid.com/hub', 'http.response.status_code': 200 } });
    expect(sent?.spans?.[1].description).toBe('Home mount');
    expect(sent?.transaction).toBe('/login');
    expect(sent?.contexts?.trace?.data).toMatchObject({ url: 'https://api.resgrid.com/hub', 'sentry.source': 'url' });
    expect(sent?.request?.headers).toEqual({ 'User-Agent': 'Test' });
  });
});
