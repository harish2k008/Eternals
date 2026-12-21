import bcrypt from 'bcryptjs';
import { prisma } from '../config/prisma.js';
import { defaultSettings } from '../config/defaultSettings.js';
import { signToken } from '../middleware/auth.js';
import { badRequest, conflict, unauthorized } from '../utils/errors.js';
import type { AuthUser } from '../types/index.js';

function publicUser(user: { id: string; email: string; fullName: string; role: string }): AuthUser {
  return { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
}

export async function registerUser(input: { fullName: string; email: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw conflict('An account with this email already exists.');
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { email, passwordHash, fullName: input.fullName.trim(), role: 'Operations Administrator' },
    });
    await tx.applicationSettings.create({
      data: { userId: created.id, data: defaultSettings(created) as object },
    });
    await tx.auditLog.create({
      data: {
        userId: created.id,
        action: 'auth.registered',
        title: 'Account created',
        detail: `Account registered for ${email}.`,
      },
    });
    return created;
  });
  const authUser = publicUser(user);
  return { user: authUser, token: signToken(authUser) };
}

export async function loginUser(input: { email: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  // Compare against a dummy hash when the user is missing to reduce timing differences.
  const hash = user?.passwordHash ?? '$2a$12$C6UzMDM.H6dfI/f/IKcEeO7Xkq5x5Q6fPj0n0nWfG3V6bY2h8pQ0K';
  const valid = await bcrypt.compare(input.password, hash);
  if (!user || !valid) throw unauthorized('Invalid email or password.');
  const authUser = publicUser(user);
  await prisma.auditLog.create({
    data: { userId: user.id, action: 'auth.login', title: 'Signed in', detail: `${email} signed in.` },
  });
  return { user: authUser, token: signToken(authUser) };
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw unauthorized();
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) throw badRequest('Current password is incorrect.');
  if (currentPassword === newPassword) {
    throw badRequest('The new password must be different from the current password.');
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.auditLog.create({
      data: { userId, action: 'auth.password_changed', title: 'Password changed', detail: 'Password was updated.' },
    });
  });
  return { changed: true };
}

export async function getProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, fullName: true, role: true, createdAt: true },
  });
  if (!user) throw unauthorized();
  return { ...user, createdAt: user.createdAt.toISOString() };
}
