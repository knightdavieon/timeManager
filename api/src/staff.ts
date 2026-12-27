import { prisma } from './db';
import { ApiError } from './errors';

export async function assertStaff(id: string): Promise<void> {
  if (!(await prisma.user.count({ where: { id, role: 'staff' } }))) {
    throw new ApiError(404, 'NOT_FOUND', 'Staff member not found');
  }
}
