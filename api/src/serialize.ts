import type { Shift, TimeEntry, User } from '@prisma/client';

export type Role = 'owner' | 'staff';

/** Public user shape from API_CONTRACT.md. Never include hashes. */
export function toUserDto(u: User) {
  return { id: u.id, name: u.name, email: u.email, role: u.role as Role, active: u.active };
}

export function toShiftDto(s: Shift) {
  return { id: s.id, staffId: s.staffId, start: s.start, end: s.end, note: s.note };
}

export function toTimeEntryDto(e: TimeEntry) {
  return {
    id: e.id,
    userId: e.userId,
    clockIn: e.clockIn,
    clockOut: e.clockOut,
    deviceId: e.deviceId,
    autoClosed: e.autoClosed,
  };
}
