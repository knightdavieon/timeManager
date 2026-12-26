import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { resetLoginLimits } from '../src/loginLimits';

export const app = createApp();

export async function resetDb() {
  resetLoginLimits();
  await prisma.restDayDecision.deleteMany();
  await prisma.shortDecision.deleteMany();
  await prisma.dailyRate.deleteMany();
  await prisma.holiday.deleteMany();
  await prisma.paySettings.deleteMany();
  await prisma.replacedEntry.deleteMany();
  await prisma.correctionRequest.deleteMany();
  await prisma.leaveRequest.deleteMany();
  await prisma.shiftAlert.deleteMany();
  await prisma.timeEntry.deleteMany();
  await prisma.pinFailure.deleteMany();
  await prisma.kioskPunch.deleteMany();
  await prisma.device.deleteMany();
  await prisma.pairingCode.deleteMany();
  await prisma.shift.deleteMany();
  await prisma.user.deleteMany();
  await prisma.logo.deleteMany();
  await prisma.pinKey.deleteMany();
}

export async function createUser(opts: { email: string; role: 'owner' | 'staff'; password?: string; active?: boolean }) {
  return prisma.user.create({
    data: {
      name: opts.email.split('@')[0],
      email: opts.email,
      role: opts.role,
      active: opts.active ?? true,
      passwordHash: await hashPassword(opts.password ?? 'password123'),
    },
  });
}

export async function loginToken(email: string, password = 'password123') {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res.body.token as string;
}
