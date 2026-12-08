import { createTestContext, lastRequest, ok } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts time off (TimeOff v4)', () => {
  it('reads types, my time off and who is off by local dates, a request and the approval queue by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getTimeOffTypes(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/TimeOff/GetTimeOffTypes' });
    await api.getMyTimeOff(ctx, { from: '2026-09-07', to: '2027-12-06' });
    expect(lastRequest(adapter).url).toBe('/TimeOff/GetMyTimeOff?from=2026-09-07&to=2027-12-06');
    await api.getMyTimeOff(ctx);
    expect(lastRequest(adapter).url).toBe('/TimeOff/GetMyTimeOff');
    await api.getEmployeesOff(ctx, { from: '2026-12-06', to: '2026-12-19' });
    expect(lastRequest(adapter).url).toBe('/TimeOff/GetEmployeesOff?from=2026-12-06&to=2026-12-19');
    await api.getTimeOffRequest(ctx, { id: 42 });
    expect(lastRequest(adapter).url).toBe('/TimeOff/GetTimeOffRequest?id=42');
    await api.getTimeOffApprovalQueue(ctx);
    expect(lastRequest(adapter).url).toBe('/TimeOff/GetTimeOffApprovalQueue');
  });

  it('posts the preview and submission with the same body, and each decision as JSON', async () => {
    const { ctx, adapter } = createTestContext();
    const input = { TimeOffTypeId: 3, StartDate: '2026-12-24', EndDate: null, IsPartial: true, FromTime: '13:00', ToTime: '24:00', Reason: null, ForUserId: null };

    await api.previewTimeOff(ctx, input);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/TimeOff/PreviewTimeOff' });
    expect(body(lastRequest(adapter))).toEqual(input);
    await api.submitTimeOff(ctx, input);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/TimeOff/SubmitTimeOff' });
    expect(body(lastRequest(adapter))).toEqual(input);

    await api.cancelTimeOff(ctx, { TimeOffRequestId: 42, Note: 'Plans changed' });
    expect(lastRequest(adapter).url).toBe('/TimeOff/CancelTimeOff');
    expect(body(lastRequest(adapter))).toEqual({ TimeOffRequestId: 42, Note: 'Plans changed' });
    await api.endTimeOffEarly(ctx, { TimeOffRequestId: 42 });
    expect(lastRequest(adapter).url).toBe('/TimeOff/EndTimeOffEarly');
    await api.decideTimeOff(ctx, { TimeOffRequestId: 42, Approve: false, Note: 'Short staffed' });
    expect(lastRequest(adapter).url).toBe('/TimeOff/DecideTimeOff');
    expect(body(lastRequest(adapter))).toEqual({ TimeOffRequestId: 42, Approve: false, Note: 'Short staffed' });
  });

  it('attaches a document as multipart and downloads one as bytes', async () => {
    const { ctx, adapter } = createTestContext();
    const form = new FormData();

    await api.attachTimeOffFile(ctx, form);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/TimeOff/AttachTimeOffFile', data: form });

    adapter.mockImplementationOnce(async (config) => ok(config, new Uint8Array([37, 80, 68, 70]).buffer, 200, { 'content-type': 'application/pdf' }));
    const file = await api.getTimeOffFile(ctx, { id: 7 });
    expect(lastRequest(adapter)).toMatchObject({ url: '/TimeOff/GetTimeOffFile?id=7', responseType: 'arraybuffer' });
    expect(file.contentType).toBe('application/pdf');
    expect(file.data.byteLength).toBe(4);
  });
});
