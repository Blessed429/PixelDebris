import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';
import type { AuthUser, UserRole, WasteReport } from '../src/types/pixeldebris.ts';

export const SESSION_COOKIE_NAME = 'pixeldebris_sid';

interface DbUserRow {
  id: string;
  full_name: string;
  email: string;
  employee_id: string | null;
  phone: string | null;
  password_hash: string;
  role: UserRole;
  ward: string | null;
  city: string | null;
  assigned_vehicle_id: string | null;
  mfa_enabled: number;
  mfa_secret: string | null;
  is_active: number;
  created_at: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authSessionId?: string;
}

// Per-IP & identifier login rate limiting (in-memory sliding window)
const failedAttempts = new Map<string, { count: number; firstAttemptMs: number; lockedUntilMs: number }>();
const MAX_FAILED_ATTEMPTS = 15;
const WINDOW_MS = 5 * 60 * 1000;
const LOCKOUT_MS = 15 * 1000; // 15s brief throttle instead of aggressive 10m lockout

export function resetRateLimits(): void {
  failedAttempts.clear();
}

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry) return { allowed: true, retryAfterSec: 0 };

  if (entry.lockedUntilMs > now) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.lockedUntilMs - now) / 1000),
    };
  }

  if (now - entry.firstAttemptMs > WINDOW_MS) {
    failedAttempts.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLogin(key: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || now - entry.firstAttemptMs > WINDOW_MS) {
    failedAttempts.set(key, { count: 1, firstAttemptMs: now, lockedUntilMs: 0 });
    return;
  }
  const nextCount = entry.count + 1;
  entry.count = nextCount;
  if (nextCount >= MAX_FAILED_ATTEMPTS) {
    entry.lockedUntilMs = now + LOCKOUT_MS;
  }
  failedAttempts.set(key, entry);
}

export function clearFailedLogins(key: string): void {
  failedAttempts.delete(key);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

// RFC 6238 TOTP (6-digit, 30s step) using Node built-in crypto
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) {
    bits += b.toString(2).padStart(8, '0');
  }
  let secret = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    secret += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  return secret;
}

function base32ToBuffer(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx >= 0) {
      bits += idx.toString(2).padStart(5, '0');
    }
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function computeTotpCode(secret: string, timeStepOffset = 0): string {
  const key = base32ToBuffer(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotpCode(secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) {
      return true;
    }
  }
  return false;
}

export function mapDbUser(row: DbUserRow): AuthUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    employeeId: row.employee_id,
    phone: row.phone,
    role: row.role,
    ward: row.ward,
    city: row.city,
    assignedVehicleId: row.assigned_vehicle_id,
    mfaEnabled: Boolean(row.mfa_enabled),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function setSessionCookie(res: Response, rawToken: string, rememberMe: boolean): void {
  const maxAgeMs = rememberMe ? 14 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function verifyCsrfForCookieMutation(req: Request): boolean {
  // Requests carrying an explicit Bearer token in Authorization header are immune to ambient cookie CSRF
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return true;
  }

  // Modern browsers send Sec-Fetch-Site: 'same-origin' or 'same-site' for same-origin app calls
  const secFetchSite = req.headers['sec-fetch-site'];
  if (secFetchSite === 'same-origin' || secFetchSite === 'same-site') {
    return true;
  }

  // Custom client header check
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }

  // Check Origin or Referer against host or allowed suffixes
  const origin = (req.headers.origin as string | undefined) || (req.headers.referer as string | undefined);
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      if (host && (parsedOrigin.host === host || parsedOrigin.hostname === host)) {
        return true;
      }
      if (
        parsedOrigin.hostname === 'localhost' ||
        parsedOrigin.hostname === '127.0.0.1' ||
        parsedOrigin.hostname.endsWith('.run.app')
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return true;
}

export function extractSessionToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export function resolveSessionUser(req: Request): { user: AuthUser; sessionId: string; viaCookie: boolean } | null {
  const { token, viaCookie } = extractSessionToken(req);
  if (!token) return null;

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND u.is_active = 1`,
    )
    .get(tokenHash) as (DbUserRow & { session_id: string; expires_at: string }) | undefined;

  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }

  return {
    user: mapDbUser(row),
    sessionId: row.session_id,
    viaCookie,
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const resolved = resolveSessionUser(req);
  if (!resolved) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }

  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (isMutation && resolved.viaCookie && !verifyCsrfForCookieMutation(req)) {
    res.status(403).json({ error: 'CSRF verification failed for session request.' });
    return;
  }

  req.authUser = resolved.user;
  req.authSessionId = resolved.sessionId;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

export function sanitizeReportForRole(report: WasteReport, viewer: AuthUser): WasteReport {
  if (viewer.role === 'administrator') {
    return report;
  }

  const isOwner = viewer.role === 'resident' && report.residentId === viewer.id;

  if (viewer.role === 'collection_team') {
    // Collection teams receive ONLY confirmed waste location and operational details
    return {
      ...report,
      reportedBy: 'Verified Resident',
      residentId: null,
      submissionLat: null,
      submissionLng: null,
      submissionAccuracyM: null,
      photoLat: null,
      photoLng: null,
      photoCapturedAt: null,
      photoLocationSource: null,
    };
  }

  // Resident view: full details for their own reports; anonymised & submission-coords-redacted for public map reports
  if (isOwner) {
    return report;
  }

  return {
    ...report,
    reportedBy: 'Community Member',
    residentId: null,
    submissionLat: null,
    submissionLng: null,
    submissionAccuracyM: null,
  };
}
