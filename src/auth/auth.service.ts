import crypto from 'node:crypto';
import { promisify } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { DatabaseService } from '../database/database.service.js';
import { users } from '../database/schema/index.js';

const scryptAsync = promisify(crypto.scrypt);
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
export const AUTH_COOKIE_NAME = 'sv_session';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: 'customer' | 'admin';
  iat: number;
  exp: number;
}

@Injectable()
export class AuthService {
  constructor(private readonly database: DatabaseService) {}

  private getJwtSecret(): string {
    const configured = process.env.JWT_SECRET?.trim();
    return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
  }

  async hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = (await scryptAsync(password, salt, 64)) as Buffer;
    return `scrypt$${salt}$${derived.toString('hex')}`;
  }

  async verifyPassword(storedHash: string, password: string): Promise<boolean> {
    if (storedHash.startsWith('scrypt$')) {
      const [, salt, hex] = storedHash.split('$');
      if (!salt || !hex) return false;
      const derived = (await scryptAsync(password, salt, 64)) as Buffer;
      const expected = Buffer.from(hex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    }
    return false;
  }

  signToken(user: { id: string; email: string; name: string; role: 'customer' | 'admin' }): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: AuthTokenPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      iat: now,
      exp: now + 7 * 24 * 60 * 60,
    };
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getJwtSecret())
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');
    return `${headerB64}.${payloadB64}.${sig}`;
  }

  verifyToken(token: string): AuthTokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.getJwtSecret())
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');
    const sigBuf = Buffer.from(sigB64);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    try {
      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AuthTokenPayload;
      if (!payload.sub || !payload.email || payload.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      return {
        ...payload,
        role: payload.role === 'admin' ? 'admin' : 'customer',
      };
    } catch {
      return null;
    }
  }

  extractToken(req: Request): string | null {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return bearer;
    }
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) return null;
    for (const pair of cookieHeader.split(';')) {
      const [rawKey, ...rest] = pair.trim().split('=');
      if (rawKey === AUTH_COOKIE_NAME) {
        return decodeURIComponent(rest.join('='));
      }
    }
    return null;
  }

  setAuthCookie(res: Response, token: string): void {
    const isProd = process.env.NODE_ENV === 'production';
    const parts = [
      `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      `Max-Age=${7 * 24 * 60 * 60}`,
      'HttpOnly',
      isProd ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (isProd) parts.push('Secure', 'Partitioned');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  clearAuthCookie(res: Response): void {
    const parts = [`${AUTH_COOKIE_NAME}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'SameSite=Lax'];
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  async hasAdminUser(): Promise<boolean> {
    const existing = await this.database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);
    return existing.length > 0;
  }

  async signup(input: { name?: string; email?: string; password?: string }) {
    const name = input.name?.trim() ?? '';
    const email = input.email?.trim().toLowerCase() ?? '';
    const password = input.password ?? '';
    if (name.length < 2 || !email.includes('@') || password.length < 8) {
      throw new BadRequestException('Invalid signup details (password min 8 chars)');
    }

    const existing = await this.database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await this.hashPassword(password);
    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const [created] = await this.database.db
      .insert(users)
      .values({ id, name, email, passwordHash, role: 'customer' })
      .returning();

    const user = { id: created.id, name: created.name, email: created.email, role: 'customer' as const };
    const token = this.signToken(user);
    return { user, token };
  }

  async claimAdmin(input: { name?: string; email?: string; password?: string }) {
    if (await this.hasAdminUser()) {
      throw new ForbiddenException('Admin account has already been claimed');
    }
    const name = input.name?.trim() ?? '';
    const email = input.email?.trim().toLowerCase() ?? '';
    const password = input.password ?? '';
    if (name.length < 2 || !email.includes('@') || password.length < 8) {
      throw new BadRequestException('Invalid admin details (password min 8 chars)');
    }

    const existing = await this.database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await this.hashPassword(password);
    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const [created] = await this.database.db
      .insert(users)
      .values({ id, name, email, passwordHash, role: 'admin' })
      .returning();

    const user = { id: created.id, name: created.name, email: created.email, role: 'admin' as const };
    const token = this.signToken(user);
    return { user, token };
  }

  async login(input: { email?: string; password?: string }) {
    const email = input.email?.trim().toLowerCase() ?? '';
    const password = input.password ?? '';
    if (!email.includes('@') || !password) {
      throw new BadRequestException('Email and password are required');
    }

    const [found] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!found || !(await this.verifyPassword(found.passwordHash, password))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const role = found.role === 'admin' ? ('admin' as const) : ('customer' as const);
    const user = { id: found.id, name: found.name, email: found.email, role };
    const token = this.signToken(user);
    return { user, token };
  }

  async getPublicUserById(id: string) {
    const [u] = await this.database.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        status: users.status,
        tier: users.tier,
        avatarUrl: users.avatarUrl,
        timezone: users.timezone,
        language: users.language,
        bio: users.bio,
        twoFactorEnabled: users.twoFactorEnabled,
        loginCount: users.loginCount,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return u ?? null;
  }

  async updateProfile(
    userId: string,
    patch: {
      name?: string;
      email?: string;
      phone?: string;
      timezone?: string;
      language?: string;
      bio?: string;
      twoFactorEnabled?: boolean;
    },
  ) {
    const [existing] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!existing) throw new UnauthorizedException('User not found');

    const [updated] = await this.database.db
      .update(users)
      .set({
        name: patch.name?.trim() || existing.name,
        email: patch.email?.trim().toLowerCase() || existing.email,
        phone: patch.phone !== undefined ? patch.phone : existing.phone,
        timezone: patch.timezone !== undefined ? patch.timezone : existing.timezone,
        language: patch.language !== undefined ? patch.language : existing.language,
        bio: patch.bio !== undefined ? patch.bio : existing.bio,
        twoFactorEnabled:
          typeof patch.twoFactorEnabled === 'boolean'
            ? patch.twoFactorEnabled
            : existing.twoFactorEnabled,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    return {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      role: updated.role,
      timezone: updated.timezone,
      language: updated.language,
      bio: updated.bio,
      twoFactorEnabled: updated.twoFactorEnabled,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  async changePassword(userId: string, currentPassword?: string, newPassword?: string) {
    if (!currentPassword || !newPassword || newPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 characters');
    }
    const [existing] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!existing || !(await this.verifyPassword(existing.passwordHash, currentPassword))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    const passwordHash = await this.hashPassword(newPassword);
    await this.database.db
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, userId));
    return { ok: true };
  }
}
