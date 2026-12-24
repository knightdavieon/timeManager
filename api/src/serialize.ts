import type { Shift, TimeEntry, User } from '@prisma/client';
import { parseFlags } from './flags';

export type Role = 'owner' | 'staff';

/** Public user shape from API_CONTRACT.md. Never include hashes. */
export function toUserDto(u: User) {
  return { id: u.id, name: u.name, email: u.email, role: u.role as Role, active: u.active };
}

export function toShiftDto(s: Shift) {
  return { id: s.id, staffId: s.staffId, start: s.start, end: s.end, note: s.note };
}

/** Use toTimeEntryDtos (late.ts), which works out lateMinutes. */
export function toTimeEntryDto(e: TimeEntry, lateMinutes: number | null) {
  return {
    id: e.id,
    userId: e.userId,
    clockIn: e.clockIn,
    clockOut: e.clockOut,
    deviceId: e.deviceId,
    autoClosed: e.autoClosed,
    clockInReceivedAt: e.clockInReceivedAt,
    clockOutReceivedAt: e.clockOutReceivedAt,
    flags: parseFlags(e.flags),
    lateMinutes,
  };
}
