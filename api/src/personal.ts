import { z } from 'zod';
import { prisma } from './db';
import { personName } from './validation';

const phone = z
  .string()
  .trim()
  .max(20)
  .regex(/^[ +-]*([0-9][ +-]*){7,}$/, 'must have at least 7 digits, and only digits, spaces, + or -');

/** What the form of a new employee must have. */
export const personalFields = {
  phone,
  address: z.string().trim().min(1).max(300),
  emergencyName: personName,
  emergencyPhone: phone,
};

/** All four are required, so that leaving one out cannot clear it by accident. Null clears it. */
export const personalSchema = z.object({
  phone: phone.nullable(),
  address: personalFields.address.nullable(),
  emergencyName: personName.nullable(),
  emergencyPhone: phone.nullable(),
});
export type Personal = z.infer<typeof personalSchema>;

export async function getPersonal(staffId: string): Promise<Personal> {
  const saved = await prisma.personalDetails.findUnique({ where: { staffId } });
  return {
    phone: saved?.phone ?? null,
    address: saved?.address ?? null,
    emergencyName: saved?.emergencyName ?? null,
    emergencyPhone: saved?.emergencyPhone ?? null,
  };
}

export async function setPersonal(staffId: string, data: Personal): Promise<Personal> {
  await prisma.personalDetails.upsert({ where: { staffId }, create: { ...data, staffId }, update: data });
  return data;
}
