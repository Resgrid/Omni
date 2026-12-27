// Event-code parsing table (resgrid-realtime-push skill), ported from the Responder/Unit store tests
// (call-closed, communication-test, mfa-approval parsing) and extended to every code Core sends.
import { categoryForEventCode, extractPushNotificationData, isCriticalEventCode, parseEventCode, resolveNotificationTarget } from '../event-codes';

describe('parseEventCode', () => {
  it.each([
    // [eventCode, kind, id, extra target fields]
    ['C1234', 'call', '1234', {}],
    ['C:1234', 'call', '1234', {}],
    ['c:1234', 'call', '1234', {}],
    ['NC:1234', 'call', '1234', { closed: true }],
    ['nc:77', 'call', '77', { closed: true }],
    ['M5678', 'message', '5678', {}],
    ['M:5678', 'message', '5678', {}],
    ['N42', 'notification', '42', {}],
    ['N:42', 'notification', '42', {}],
    ['t:9012', 'chat', '9012', { chatType: 'direct' }],
    ['T:9012', 'chat', '9012', { chatType: 'direct' }],
    ['g:3456', 'chat', '3456', { chatType: 'group' }],
    ['G:6a1f0c4e-1b2c-4d5e-8f90-1234567890ab', 'chat', '6a1f0c4e-1b2c-4d5e-8f90-1234567890ab', { chatType: 'group' }],
    ['CT:abc123token', 'communicationTest', 'abc123token', {}],
    ['ct:abc', 'communicationTest', 'abc', {}],
    ['NWO:88', 'workOrder', '88', {}],
    ['NA:approval-1', 'signInApproval', 'approval-1', {}],
    ['RCA:9b7c2d10-4e5f-4a6b-8c9d-0123456789ab', 'recurringCallAlert', '9b7c2d10-4e5f-4a6b-8c9d-0123456789ab', {}],
    ['DQ:5f1c2d10-4e5f-4a6b-8c9d-0123456789ab', 'deskItem', '5f1c2d10-4e5f-4a6b-8c9d-0123456789ab', {}],
    ['DR:5f1c2d10-4e5f-4a6b-8c9d-0123456789ab', 'deskIntakeReview', '5f1c2d10-4e5f-4a6b-8c9d-0123456789ab', {}],
    ['DB:7a2c2d10-4e5f-4a6b-8c9d-0123456789ab', 'deskBreak', '7a2c2d10-4e5f-4a6b-8c9d-0123456789ab', {}],
    ['W:9012', 'weatherAlert', '9012', {}],
    ['W15', 'weatherAlert', '15', {}],
    ['TO:55', 'timeOff', '55', {}],
    ['to:55', 'timeOff', '55', {}],
  ])('reads %s as %s %s', (eventCode, kind, id, extra) => {
    const parsed = parseEventCode(eventCode);
    expect(parsed.kind).toBe(kind);
    expect(parsed.id).toBe(id);
    expect(parsed.target).toEqual({ kind, id, ...extra });
  });

  it('splits on the first colon only, so an id containing one survives', () => {
    expect(parseEventCode('t:channel:with:colons').target).toEqual({ kind: 'chat', id: 'channel:with:colons', chatType: 'direct' });
  });

  it('checks whole prefixes before the first character', () => {
    // CT would otherwise be a call, NWO/NA/NC a plain notification.
    expect(parseEventCode('CT:1').kind).toBe('communicationTest');
    expect(parseEventCode('NWO:1').kind).toBe('workOrder');
    expect(parseEventCode('NA:1').kind).toBe('signInApproval');
    // R alone is no kind: a recurring call alert is only its whole prefix.
    expect(parseEventCode('RCA:1').kind).toBe('recurringCallAlert');
    expect(parseEventCode('R:1').kind).toBe('unknown');
    // Dispatcher desk codes exist only as whole prefixes (D alone is no kind).
    expect(parseEventCode('dq:1').kind).toBe('deskItem');
    expect(parseEventCode('DB:1').kind).toBe('deskBreak');
    expect(parseEventCode('D:1').kind).toBe('unknown');
    expect(parseEventCode('NC:1').target?.closed).toBe(true);
  });

  it('routes fire watch and impairment alerts (Industrial ERT G3) as ordinary notifications, never calls', () => {
    expect(parseEventCode('FW:0b6c7e1a-6f0c-4a54-9f1e-2c3a4b5c6d7e')).toMatchObject({
      kind: 'fireWatch',
      target: { kind: 'fireWatch', id: '0b6c7e1a-6f0c-4a54-9f1e-2c3a4b5c6d7e' },
      critical: false,
      category: 'notifications',
    });
    expect(parseEventCode('fim:imp-1')).toMatchObject({ kind: 'fireImpairment', target: { kind: 'fireImpairment', id: 'imp-1' }, critical: false });
    expect(parseEventCode('FW:../etc').target).toBeNull();
    expect(parseEventCode('F:1').kind).toBe('unknown');
  });

  it('routes time off requests (Shifts SM4) by their numeric id, and never as a chat DM', () => {
    // Core sends TO:{timeOffRequestId} for a request waiting, escalated and decided / cancelled. The first character
    // alone would read it as `t:` (a chat DM to channel 55).
    expect(parseEventCode('TO:55')).toMatchObject({ kind: 'timeOff', target: { kind: 'timeOff', id: '55' }, critical: false });
    expect(parseEventCode('TO:55').target?.chatType).toBeUndefined();

    // Not a request id: no target, so no route (and never a chat).
    for (const code of ['TO:abc', 'TO:0', 'TO:-1', 'TO:5.5', 'TO:55/1', 'TO:', 'TO:../55']) {
      expect(parseEventCode(code).kind).toBe('timeOff');
      expect(parseEventCode(code).target).toBeNull();
    }

    // The chat codes are unchanged.
    expect(parseEventCode('t:55').target).toEqual({ kind: 'chat', id: '55', chatType: 'direct' });
    expect(parseEventCode('T:55').target).toEqual({ kind: 'chat', id: '55', chatType: 'direct' });
    // The colon-less legacy form is one letter + digits only, so TO55 is no code at all.
    expect(parseEventCode('TO55').kind).toBe('unknown');
  });

  it('routes Shifts SM5 vacancy offers (VO:) and recalls (RC:) by their answer token, lowercased', () => {
    const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    expect(parseEventCode(`VO:${token}`)).toMatchObject({ kind: 'vacancyOffer', target: { kind: 'vacancyOffer', id: token }, category: 'notifications', critical: false });
    expect(parseEventCode(`vo:${token.toUpperCase()}`).target).toEqual({ kind: 'vacancyOffer', id: token });
    expect(parseEventCode(`RC:${token}`)).toMatchObject({ kind: 'recall', target: { kind: 'recall', id: token }, category: 'notifications', critical: false });

    // RC is not RCA (a recurring call alert), nor R (no kind).
    expect(parseEventCode('RCA:9b7c2d10-4e5f-4a6b-8c9d-0123456789ab').kind).toBe('recurringCallAlert');
    expect(parseEventCode(`rc:${token}`).kind).toBe('recall');

    // Not a token: no target, so no route.
    for (const code of ['VO:abc', 'VO:', `VO:${token}0`, 'VO:../x', `RC:${token.slice(1)}`, 'RC:zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', 'RC:12']) {
      expect(parseEventCode(code).kind).not.toBe('unknown');
      expect(parseEventCode(code).target).toBeNull();
    }

    // V alone is no kind, and the colon-less form is never an offer.
    expect(parseEventCode('V:1').kind).toBe('unknown');
    expect(parseEventCode(`VO${token}`).kind).toBe('unknown');
  });

  it('routes Shifts SM1 shift notices (SH:) to the shift day by its numeric id', () => {
    expect(parseEventCode('SH:123')).toMatchObject({ kind: 'shiftDay', prefix: 'sh', id: '123', target: { kind: 'shiftDay', id: '123' }, category: 'notifications', critical: false });
    expect(parseEventCode('sh:7').target).toEqual({ kind: 'shiftDay', id: '7' });
    expect(resolveNotificationTarget('SH:42')).toEqual({ kind: 'shiftDay', id: '42' });

    // Not a shift day id: no target, so no route.
    for (const code of ['SH:abc', 'SH:0', 'SH:-1', 'SH:5.5', 'SH:55/1', 'SH:', 'SH:../55']) {
      expect(parseEventCode(code).kind).toBe('shiftDay');
      expect(parseEventCode(code).target).toBeNull();
    }

    // S alone is no kind, and the colon-less form is never a shift notice.
    expect(parseEventCode('S:1').kind).toBe('unknown');
    expect(parseEventCode('SH123').kind).toBe('unknown');
  });

  it('reads a department announcement (NDA:) as one, never as an ordinary notification or a call', () => {
    expect(parseEventCode('NDA:41')).toMatchObject({ kind: 'announcement', prefix: 'nda', id: '41', target: { kind: 'announcement', id: '41' }, category: 'notifications', critical: false });
  });

  it('routes Workforce Pro bid pushes (BT:) to the round by its Guid, lowercased', () => {
    const roundId = '6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30';
    expect(parseEventCode(`BT:${roundId}`)).toMatchObject({ kind: 'bidTurn', prefix: 'bt', id: roundId, target: { kind: 'bidTurn', id: roundId }, category: 'notifications', critical: false });
    expect(parseEventCode(`bt:${roundId.toUpperCase()}`).target).toEqual({ kind: 'bidTurn', id: roundId });
    expect(resolveNotificationTarget(`BT:${roundId}`)).toEqual({ kind: 'bidTurn', id: roundId });

    // Not a round Guid: no target, so no route.
    for (const code of ['BT:abc', 'BT:', 'BT:123', `BT:${roundId}0`, `BT:${roundId.replace(/-/g, '')}`, 'BT:../x', `BT:${roundId.slice(1)}`]) {
      expect(parseEventCode(code).kind).toBe('bidTurn');
      expect(parseEventCode(code).target).toBeNull();
    }

    // B alone is no kind, and the colon-less form is never a bid push.
    expect(parseEventCode('B:1').kind).toBe('unknown');
    expect(parseEventCode('BT123').kind).toBe('unknown');
  });

  it.each(['M0', 'M:0', 'M:abc'])('gives %p no target: there is no such message to open', (eventCode) => {
    expect(parseEventCode(eventCode)).toMatchObject({ kind: 'message', target: null });
  });

  it('falls back to the first character for unknown multi-letter prefixes', () => {
    expect(parseEventCode('NX:5').kind).toBe('notification');
    expect(parseEventCode('MSG:5').kind).toBe('message');
  });

  it('reads the colon-less legacy form only as one type letter followed by digits', () => {
    expect(parseEventCode('C1234').kind).toBe('call');
    expect(parseEventCode('CT123').kind).toBe('unknown');
    expect(parseEventCode('NC123').kind).toBe('unknown');
    expect(parseEventCode('Cabc').kind).toBe('unknown');
    expect(parseEventCode('X123').kind).toBe('unknown');
  });

  it.each(['', '   ', ':123', 'Z:1', 'hello', '1234'])('treats %p as unknown with no target', (eventCode) => {
    const parsed = parseEventCode(eventCode);
    expect(parsed.kind).toBe('unknown');
    expect(parsed.id).toBe('');
    expect(parsed.target).toBeNull();
  });

  it.each([undefined, null, 42, {}, ['C1']])('treats a non-string %p as unknown', (eventCode) => {
    expect(parseEventCode(eventCode).kind).toBe('unknown');
    expect(parseEventCode(eventCode).target).toBeNull();
  });

  describe('malicious ids are refused by isSafeRouteId', () => {
    it.each(['C:../settings', 'C:1/2', 't:abc/../../admin', 'g:x?redirect=evil', 'M:5#frag', 'NWO:a\\b', 'NA:..', 'CT:.', 'C:', 'NC:', 't:\u0000x', 'W:1\n2'])('%p has no target', (eventCode) => {
      expect(parseEventCode(eventCode).target).toBeNull();
      expect(resolveNotificationTarget(eventCode)).toBeNull();
    });

    it('still reports the kind for the modal', () => {
      expect(parseEventCode('C:../settings').kind).toBe('call');
    });
  });

  it('turns the assistant channel into a chatbot target', () => {
    const isChatbotChannel = (id: string) => id === 'bot-1';
    expect(parseEventCode('t:bot-1', { isChatbotChannel }).target).toEqual({ kind: 'chatbot', id: 'bot-1' });
    expect(parseEventCode('t:other', { isChatbotChannel }).target).toEqual({ kind: 'chat', id: 'other', chatType: 'direct' });
  });

  it('treats a throwing chatbot check as an ordinary chat', () => {
    expect(
      parseEventCode('g:5', {
        isChatbotChannel: () => {
          throw new Error('boom');
        },
      }).target
    ).toEqual({ kind: 'chat', id: '5', chatType: 'group' });
  });
});

describe('first-letter rule (Core NovuProvider)', () => {
  it.each([
    ['C1', 'calls', true],
    ['CT:1', 'calls', true],
    ['NC:1', 'notifications', false],
    ['M:1', 'messages', false],
    ['N1', 'notifications', false],
    ['NWO:1', 'notifications', false],
    ['NA:1', 'notifications', false],
    ['RCA:1', 'notifications', false],
    ['DQ:1', 'notifications', false],
    ['DB:1', 'notifications', false],
    ['t:1', 'chats', false],
    ['g:1', 'chats', false],
    ['W:1', 'notifications', false],
  ])('%s → category %s, critical %s', (eventCode, category, critical) => {
    expect(categoryForEventCode(eventCode)).toBe(category);
    expect(isCriticalEventCode(eventCode)).toBe(critical);
    expect(parseEventCode(eventCode).category).toBe(category);
    expect(parseEventCode(eventCode).critical).toBe(critical);
  });
});

describe('extractPushNotificationData', () => {
  it('reads content.data on Android', () => {
    expect(extractPushNotificationData({ content: { data: { eventCode: 'C1', type: '7' } } })).toEqual({ eventCode: 'C1', data: { eventCode: 'C1', type: '7' } });
  });

  it('falls back to the iOS payload.body', () => {
    const result = extractPushNotificationData({ content: { data: {} }, trigger: { type: 'push', payload: { aps: { alert: 'x' }, body: { eventCode: 't:5', type: '13' } } } });
    expect(result.eventCode).toBe('t:5');
    expect(result.data).toEqual({ eventCode: 't:5', type: '13' });
  });

  it('falls back to a top-level payload key, then aps', () => {
    expect(extractPushNotificationData({ content: { data: null }, trigger: { payload: { eventCode: 'M9' } } }).eventCode).toBe('M9');
    expect(extractPushNotificationData({ content: { data: null }, trigger: { payload: { aps: { eventCode: 'N3' } } } }).eventCode).toBe('N3');
  });

  it('returns no event code when none is anywhere', () => {
    expect(extractPushNotificationData({ content: { data: { other: 1 } }, trigger: null })).toEqual({ eventCode: undefined, data: { other: 1 } });
    expect(extractPushNotificationData({ content: { data: { eventCode: 5 } } }).eventCode).toBeUndefined();
  });
});
