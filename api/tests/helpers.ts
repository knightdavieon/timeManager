import { crc32, deflateSync } from 'node:zlib';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { resetLoginLimits } from '../src/loginLimits';

export const app = createApp();

export async function resetDb() {
  resetLoginLimits();
  await prisma.documentSignature.deleteMany();
  await prisma.documentVersion.deleteMany();
  await prisma.employmentDetails.deleteMany();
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

export function pngChunk(type: string, data: Buffer): Buffer {
  const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A real 1x1 PNG, made up to `bytes` with a text chunk. */
export function png(bytes = 0): Buffer {
  const start = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', Buffer.from('00000001000000010800000000', 'hex')),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 0]))),
  ]);
  const end = pngChunk('IEND', Buffer.alloc(0));
  const padding = bytes - start.length - end.length - 12;
  return Buffer.concat([start, ...(padding > 0 ? [pngChunk('tEXt', Buffer.alloc(padding, 'x'))] : []), end]);
}
