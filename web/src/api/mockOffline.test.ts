import { describe, expect, it } from 'vitest';
import { encryptPin } from '../kiosk/pinCrypto';
import { createMockOffline, newEntry } from './mockOffline';
import type { PunchAction, PunchIssue, SavedAction } from './types';

const at = (hour: number) => new Date(Date.UTC(2026, 11, 1, hour)).toISOString();

async function setup() {
  const entries = [newEntry('later', 'sam', at(12), at(14))];
  const issues: PunchIssue[] = [];
  const server = createMockOffline([{ id: 'sam', name: 'Sam', active: true, pin: '1234' }], entries, issues);
  const pinKey = await server.pinKey();
  let n = 0;
  const punch = async (action: SavedAction, hour: number, pin = '1234') => ({
    id: `p${n++}`,
    staffId: 'sam',
    action,
    punchedAt: at(hour),
    pinKeyId: pinKey.id,
    encryptedPin: await encryptPin(pinKey, pin),
  });
  const sync = async (...punches: Promise<Awaited<ReturnType<typeof punch>>>[]) =>
    server.sync({ sentAt: new Date().toISOString(), pendingCount: 0, punches: await Promise.all(punches) });
  const hours = () => entries.map((e) => [e.clockIn, e.clockOut]);
  return { server, issues, punch, sync, hours };
}

describe('mock saved punches', () => {
  it('holds unanswered punches, and wants an action to approve them', async () => {
    const { server, issues, punch, sync } = await setup();
    await sync(punch('unknown', 15), punch('unknown', 16, '9999'));
    expect(issues.map((i) => i.reason)).toEqual(['NO_ACTION', 'WRONG_PIN']);
    expect(() => server.decide('p0', 'approve', 'O')).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    server.decide('p0', 'approve', 'O', 'in');
    expect(issues.map((i) => i.status)).toEqual(['approved', 'open']);
  });

  it('keeps the answer of a punch that does not fit, uses it for another approval, and lets it change', async () => {
    const { server, issues, punch, sync, hours } = await setup();
    await sync(punch('unknown', 8), punch('unknown', 11));
    const refused = (id: string, action?: PunchAction) =>
      expect(() => server.decide(id, 'approve', 'O', action)).toThrow(expect.objectContaining({ code: 'PUNCH_CONFLICT' }));
    refused('p0', 'out');
    refused('p0');
    refused('p1', 'out');
    expect(issues.map((i) => [i.action, i.status])).toEqual([['out', 'open'], ['out', 'open']]);
    expect(hours()).toHaveLength(1);
    server.decide('p0', 'approve', 'O', 'in');
    expect(hours()).toEqual([[at(12), at(14)], [at(8), at(11)]]);
    expect(issues.map((i) => [i.action, i.status])).toEqual([['in', 'approved'], ['out', 'approved']]);
  });

  it('applies earlier hours only as a pair that ends in time', async () => {
    const { issues, punch, sync, hours } = await setup();
    await sync(punch('in', 8), punch('out', 11));
    expect(hours()).toEqual([[at(12), at(14)], [at(8), at(11)]]);
    await sync(punch('in', 6));
    await sync(punch('in', 13));
    expect(issues.map((i) => i.reason)).toEqual(['OVERLAP', 'OVERLAP']);
  });

  it('approves the held clock out with an earlier clock in, or changes nothing', async () => {
    const { server, issues, punch, sync, hours } = await setup();
    await sync(punch('in', 8));
    expect(() => server.decide('p0', 'approve', 'O')).toThrow(expect.objectContaining({ code: 'PUNCH_CONFLICT' }));
    expect(hours()).toHaveLength(1);
    await sync(punch('out', 11, '9999'));
    server.decide('p0', 'approve', 'O');
    expect(hours()).toEqual([[at(12), at(14)], [at(8), at(11)]]);
    expect(issues.map((i) => i.status)).toEqual(['approved', 'approved']);
  });
});
