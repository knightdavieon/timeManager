import type { User } from '@prisma/client';

export type Role = 'owner' | 'staff';

/** Public user shape from API_CONTRACT.md. Never include hashes. */
export function toUserDto(u: User) {
  return { id: u.id, name: u.name, email: u.email, role: u.role as Role, active: u.active };
}
