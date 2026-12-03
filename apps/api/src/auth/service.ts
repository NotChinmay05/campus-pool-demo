import { randomUUID } from 'node:crypto';
import type { OtpChannel, Profile } from '@campus-pool/shared';
import {
  generateOtp,
  generateRefreshToken,
  hashOtp,
  hashRefreshToken,
  hashesMatch,
  verifyPassword,
} from './crypto.js';
import {
  AuthError,
  type AuthServiceConfig,
  type AuthStore,
  type Mailer,
  type NewSession,
  type OtpChallengeRecord,
  type ProfilePatch,
  type SessionRecord,
  type UserRecord,
} from './types.js';

export interface AuthServiceOptions {
  store: AuthStore;
  mailer: Mailer;
  config: AuthServiceConfig;
  /** Injectable for deterministic tests. */
  clock?: () => Date;
  /** Defaults to the server console, which is where OTPs must appear in development. */
  log?: (message: string) => void;
}

export interface IssuedSession {
  user: UserRecord;
  session: SessionRecord;
  refreshToken: string;
}

export interface RequestedOtp {
  expiresInSeconds: number;
  resendAfterSeconds: number;
  devCode?: string;
}

const addSeconds = (date: Date, seconds: number): Date =>
  new Date(date.getTime() + seconds * 1_000);

/** Converts a stored user into the public profile contract (no secrets). */
export function toProfile(user: UserRecord): Profile {
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerifiedAt !== null,
    phone: user.phone,
    phoneVerified: user.phoneVerifiedAt !== null,
    name: user.name,
    gender: user.gender,
    department: user.department,
    status: user.status,
    isAdmin: user.isAdmin,
    isDemo: user.isDemo,
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * Authentication rules from APP.md Section 6: allowed college domains, hashed
 * OTP challenges with expiry/attempts/cooldown, and refresh-token rotation with
 * family-wide revocation on reuse. The storage and mailer are adapters.
 */
export class AuthService {
  private readonly store: AuthStore;
  private readonly mailer: Mailer;
  private readonly config: AuthServiceConfig;
  private readonly clock: () => Date;
  private readonly log: (message: string) => void;

  constructor(options: AuthServiceOptions) {
    this.store = options.store;
    this.mailer = options.mailer;
    this.config = options.config;
    this.clock = options.clock ?? (() => new Date());
    this.log = options.log ?? ((message) => console.log(message));
  }

  private now(): Date {
    return this.clock();
  }

  private assertAllowedDomain(email: string): void {
    const at = email.lastIndexOf('@');
    const domain = at >= 0 ? email.slice(at + 1).toLowerCase() : '';
    const allowed = this.config.allowedEmailDomains.some(
      (candidate) => candidate.toLowerCase() === domain,
    );
    if (!allowed) {
      throw new AuthError(
        403,
        'EMAIL_DOMAIN_NOT_ALLOWED',
        'Use your college email address. Personal email domains are not allowed.',
      );
    }
  }

  private async checkOtpLimits(channel: OtpChannel, target: string): Promise<void> {
    const now = this.now();
    const latest = await this.store.latestChallengeAt(channel, target);
    if (latest) {
      const elapsedSeconds = (now.getTime() - latest.getTime()) / 1_000;
      if (elapsedSeconds < this.config.resendCooldownSeconds) {
        const retryAfterSeconds = Math.ceil(
          this.config.resendCooldownSeconds - elapsedSeconds,
        );
        throw new AuthError(
          429,
          'OTP_COOLDOWN',
          `Please wait ${retryAfterSeconds}s before requesting another code.`,
          { retryAfterSeconds },
        );
      }
    }

    const since = addSeconds(now, -3_600);
    const count = await this.store.countChallengesSince(channel, target, since);
    if (count >= this.config.maxOtpPerHour) {
      throw new AuthError(
        429,
        'OTP_RATE_LIMITED',
        'Too many codes requested. Try again later.',
        { retryAfterSeconds: 3_600 },
      );
    }
  }

  private async issueChallenge(
    channel: OtpChannel,
    target: string,
    ttlSeconds: number,
  ): Promise<{ requested: RequestedOtp; code: string }> {
    const now = this.now();
    await this.store.invalidateActiveChallenges(channel, target, now);
    const code = generateOtp();
    await this.store.createOtpChallenge({
      channel,
      target,
      codeHash: hashOtp(this.config.hashingSecret, channel, target, code),
      expiresAt: addSeconds(now, ttlSeconds),
      createdAt: now,
    });
    return {
      code,
      requested: {
        expiresInSeconds: ttlSeconds,
        resendAfterSeconds: this.config.resendCooldownSeconds,
        ...(this.config.devOtpEcho ? { devCode: code } : {}),
      },
    };
  }

  async requestEmailOtp(email: string): Promise<RequestedOtp> {
    this.assertAllowedDomain(email);

    const existing = await this.store.findUserByEmail(email);
    if (existing && existing.status !== 'ACTIVE') {
      throw new AuthError(403, 'ACCOUNT_BLOCKED', 'This account is not active.');
    }

    await this.checkOtpLimits('EMAIL', email);
    const { requested, code } = await this.issueChallenge(
      'EMAIL',
      email,
      this.config.emailOtpTtlSeconds,
    );

    // The OTP must always be visible in development. Nodemailer/Ethereal is a
    // best-effort delivery channel; a delivery failure must not block sign-in.
    this.log(
      `[auth] Email OTP for ${email}: ${code} (valid for ${Math.round(
        this.config.emailOtpTtlSeconds / 60,
      )} min)`,
    );
    try {
      const delivery = await this.mailer.sendEmailOtp({
        to: email,
        code,
        expiresInMinutes: Math.round(this.config.emailOtpTtlSeconds / 60),
      });
      if (delivery.previewUrl) {
        this.log(`[auth] Ethereal preview: ${delivery.previewUrl}`);
      }
    } catch (error) {
      this.log(
        `[auth] Email delivery failed for ${email}; use the console OTP. ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    return requested;
  }

  private async verifyChallenge(
    channel: OtpChannel,
    target: string,
    code: string,
  ): Promise<OtpChallengeRecord> {
    const now = this.now();
    const challenge = await this.store.findLatestChallenge(channel, target);
    if (!challenge || challenge.consumedAt) {
      throw new AuthError(400, 'OTP_NOT_FOUND', 'Request a new code first.');
    }
    if (now.getTime() > challenge.expiresAt.getTime()) {
      throw new AuthError(400, 'OTP_EXPIRED', 'This code has expired. Request a new one.');
    }
    if (challenge.attempts >= this.config.maxOtpAttempts) {
      throw new AuthError(
        429,
        'OTP_LOCKED',
        'Too many incorrect attempts. Request a new code.',
        { attemptsRemaining: 0 },
      );
    }

    const expected = hashOtp(this.config.hashingSecret, channel, target, code);
    if (!hashesMatch(challenge.codeHash, expected)) {
      const attempts = await this.store.incrementChallengeAttempts(challenge.id);
      const remaining = Math.max(0, this.config.maxOtpAttempts - attempts);
      if (remaining === 0) {
        throw new AuthError(
          429,
          'OTP_LOCKED',
          'Too many incorrect attempts. Request a new code.',
          { attemptsRemaining: 0 },
        );
      }
      throw new AuthError(400, 'OTP_INVALID', 'That code is not correct.', {
        attemptsRemaining: remaining,
      });
    }

    await this.store.consumeChallenge(challenge.id, now);
    return challenge;
  }

  async verifyEmailOtp(
    email: string,
    code: string,
    deviceInfo: string | null,
  ): Promise<IssuedSession> {
    await this.verifyChallenge('EMAIL', email, code);

    const existing = await this.store.findUserByEmail(email);
    if (existing && existing.status !== 'ACTIVE') {
      throw new AuthError(403, 'ACCOUNT_BLOCKED', 'This account is not active.');
    }

    const user = existing ?? (await this.store.createUser(email));
    const verified = user.emailVerifiedAt
      ? user
      : await this.store.markEmailVerified(user.id, this.now());

    return this.createSession(verified, deviceInfo);
  }

  async requestPhoneOtp(userId: string, phone: string): Promise<RequestedOtp> {
    await this.getActiveUser(userId);
    const owner = await this.store.findUserByPhone(phone);
    if (owner && owner.id !== userId) {
      throw new AuthError(409, 'PHONE_IN_USE', 'This phone number is already registered.');
    }

    await this.checkOtpLimits('PHONE', phone);
    const { requested, code } = await this.issueChallenge(
      'PHONE',
      phone,
      this.config.phoneOtpTtlSeconds,
    );
    this.log(
      `[auth] Phone OTP for ${phone}: ${code} (development mode; no SMS is sent)`,
    );
    return requested;
  }

  async verifyPhoneOtp(userId: string, phone: string, code: string): Promise<UserRecord> {
    await this.getActiveUser(userId);
    const owner = await this.store.findUserByPhone(phone);
    if (owner && owner.id !== userId) {
      throw new AuthError(409, 'PHONE_IN_USE', 'This phone number is already registered.');
    }

    await this.verifyChallenge('PHONE', phone, code);
    return this.store.setPhone(userId, phone, this.now());
  }

  private async createSession(
    user: UserRecord,
    deviceInfo: string | null,
  ): Promise<IssuedSession> {
    const now = this.now();
    const refreshToken = generateRefreshToken();
    const session = await this.store.createSession({
      userId: user.id,
      familyId: randomUUID(),
      refreshHash: hashRefreshToken(this.config.refreshHashingSecret, refreshToken),
      deviceInfo,
      expiresAt: addSeconds(now, this.config.refreshTtlSeconds),
      rotatedFrom: null,
    });
    return { user, session, refreshToken };
  }

  async rotateRefreshToken(refreshToken: string): Promise<IssuedSession> {
    const now = this.now();
    const refreshHash = hashRefreshToken(this.config.refreshHashingSecret, refreshToken);
    const session = await this.store.findSessionByRefreshHash(refreshHash);
    if (!session) {
      throw new AuthError(401, 'INVALID_REFRESH', 'Sign in again to continue.');
    }

    if (session.revokedAt) {
      // An old token was replayed after rotation: revoke the whole family.
      await this.store.revokeFamily(session.familyId, now);
      throw new AuthError(
        401,
        'REFRESH_REUSED',
        'This session was already refreshed. Sign in again.',
      );
    }

    if (now.getTime() > session.expiresAt.getTime()) {
      throw new AuthError(401, 'REFRESH_EXPIRED', 'Sign in again to continue.');
    }

    const user = await this.getActiveUser(session.userId);
    const nextRefreshToken = generateRefreshToken();
    const next: NewSession = {
      userId: user.id,
      familyId: session.familyId,
      refreshHash: hashRefreshToken(this.config.refreshHashingSecret, nextRefreshToken),
      deviceInfo: null,
      expiresAt: addSeconds(now, this.config.refreshTtlSeconds),
      rotatedFrom: session.id,
    };

    const rotated = await this.store.rotateSession(session.id, now, next);
    if (!rotated) {
      // Lost a concurrent rotation race; treat the presented token as reused.
      await this.store.revokeFamily(session.familyId, now);
      throw new AuthError(
        401,
        'REFRESH_REUSED',
        'This session was already refreshed. Sign in again.',
      );
    }

    return { user, session: rotated, refreshToken: nextRefreshToken };
  }

  async logout(sessionId: string): Promise<void> {
    await this.store.revokeSession(sessionId, this.now());
  }

  /** Access tokens are only accepted while their session is still valid. */
  async getValidSession(userId: string, sessionId: string): Promise<SessionRecord> {
    const session = await this.store.findSessionById(sessionId);
    if (
      !session ||
      session.userId !== userId ||
      session.revokedAt !== null ||
      this.now().getTime() > session.expiresAt.getTime()
    ) {
      throw new AuthError(401, 'SESSION_REVOKED', 'Sign in again to continue.');
    }
    return session;
  }

  async getActiveUser(userId: string): Promise<UserRecord> {
    const user = await this.store.findUserById(userId);
    if (!user) {
      throw new AuthError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }
    if (user.status !== 'ACTIVE') {
      throw new AuthError(403, 'ACCOUNT_BLOCKED', 'This account is not active.');
    }
    return user;
  }

  async updateProfile(userId: string, patch: ProfilePatch): Promise<UserRecord> {
    await this.getActiveUser(userId);
    return this.store.updateProfile(userId, patch);
  }

  async loginAdmin(email: string, password: string): Promise<UserRecord> {
    const user = await this.store.findUserByEmail(email);
    if (!user || !user.isAdmin || !user.passwordHash) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    const matches = await verifyPassword(password, user.passwordHash);
    if (!matches) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (user.status !== 'ACTIVE') {
      throw new AuthError(403, 'ACCOUNT_BLOCKED', 'This account is not active.');
    }
    return user;
  }

  listUsers(): Promise<UserRecord[]> {
    return this.store.listUsers();
  }
}
