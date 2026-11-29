import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Workforce Pro shift logs (ShiftLogs v4)', () => {
  it('reads access, the logs by query, a log, a digest and anchors by path', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getShiftLogAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/ShiftLogs/GetAccess' });
    await api.getShiftLogs(ctx, { anchorId: 'a1', perAnchor: 5 });
    expect(lastRequest(adapter).url).toBe('/ShiftLogs/GetLogs?anchorId=a1&perAnchor=5');
    await api.getShiftLogs(ctx);
    expect(lastRequest(adapter).url).toBe('/ShiftLogs/GetLogs');
    await api.getShiftLog(ctx, { id: 'l1' });
    expect(lastRequest(adapter).url).toBe('/ShiftLogs/GetLog/l1');
    await api.getShiftLogDigest(ctx, { recordId: 'r1' });
    expect(lastRequest(adapter).url).toBe('/ShiftLogs/GetDigest/r1');
    await api.getShiftLogAnchors(ctx);
    expect(lastRequest(adapter).url).toBe('/ShiftLogs/GetAnchors');
  });

  it('posts entries, the summary and each handover command as JSON, and opens a window by anchor path', async () => {
    const { ctx, adapter } = createTestContext();

    await api.addShiftLogEntry(ctx, { LogId: 'l1', TimeUtc: '2026-11-28T09:00:00Z', Category: 'equipment', Text: 'Hose 3 replaced' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/ShiftLogs/AddEntry' });
    expect(body(lastRequest(adapter))).toEqual({ LogId: 'l1', TimeUtc: '2026-11-28T09:00:00Z', Category: 'equipment', Text: 'Hose 3 replaced' });
    await api.saveShiftLogSummary(ctx, { LogId: 'l1', Summary: 'Hydrant 12 leaking' });
    expect(body(lastRequest(adapter))).toEqual({ LogId: 'l1', Summary: 'Hydrant 12 leaking' });

    for (const [action, path] of [
      [api.signShiftLogHandover, '/ShiftLogs/SignHandover'],
      [api.acknowledgeShiftLogHandover, '/ShiftLogs/AcknowledgeHandover'],
      [api.finalizeShiftLog, '/ShiftLogs/Finalize'],
      [api.reopenShiftLog, '/ShiftLogs/Reopen'],
    ] as const) {
      await action(ctx, { LogId: 'l1', Statement: 'I hand over' });
      expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: path });
      expect(body(lastRequest(adapter))).toEqual({ LogId: 'l1', Statement: 'I hand over' });
    }

    await api.openCurrentShiftLog(ctx, { anchorId: 'a1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/ShiftLogs/OpenCurrent/a1' });
    await api.saveShiftLogAnchor(ctx, { Kind: 1, GroupId: 4, IsActive: true, Revision: 0 });
    expect(lastRequest(adapter).url).toBe('/ShiftLogs/SaveAnchor');
  });
});
