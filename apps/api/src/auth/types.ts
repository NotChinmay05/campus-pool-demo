import type { Gender, OtpChannel, UserStatus } from '@campus-pool/shared';

/** Storage records used by the auth service. Keep them free of Prisma types. */

export interface UserRecord {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
  phone: string | null;
  phoneVerifiedAt: Date | null;
  name: string | null;
  gender: Gender | null;
  department: string | null;
  status: UserStatus;
  isAdmin: boolean;
  isDemo: boolean;
  passwordHash: string | null;
  createdAt: Date;
}

export interface OtpChallengeRecord {
  id: string;
  channel: OtpChannel;
  target: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  familyId: string;
  refreshHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  rotatedFrom: string | null;
  createdAt: Date;
}

export interface NewSession {
  userId: string;
  familyId: string;
  refreshHash: string;
  deviceInfo: string | null;
  expiresAt: Date;
  rotatedFrom: string | null;
}

export interface ProfilePatch {
  name?: string;
  gender?: Gender | null;
  department?: string | null;
}

export interface NewOtpChallenge {
  channel: OtpChannel;
  target: string;
  codeHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface AuthStore {
  findUserById(id: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserByPhone(phone: string): Promise<UserRecord | null>;
  createUser(email: string): Promise<UserRecord>;
  markEmailVerified(userId: string, at: Date): Promise<UserRecord>;
  setPhone(userId: string, phone: string, at: Date): Promise<UserRecord>;
  updateProfile(userId: string, patch: ProfilePatch): Promise<UserRecord>;
  listUsers(): Promise<UserRecord[]>;

  invalidateActiveChallenges(channel: OtpChannel, target: string, at: Date): Promise<void>;
  createOtpChallenge(input: NewOtpChallenge): Promise<OtpChallengeRecord>;
  findLatestChallenge(channel: OtpChannel, target: string): Promise<OtpChallengeRecord | null>;
  incrementChallengeAttempts(id: string): Promise<number>;
  consumeChallenge(id: string, at: Date): Promise<void>;
  latestChallengeAt(channel: OtpChannel, target: string): Promise<Date | null>;
  countChallengesSince(channel: OtpChannel, target: string, since: Date): Promise<number>;

  createSession(input: NewSession): Promise<SessionRecord>;
  findSessionById(sessionId: string): Promise<SessionRecord | null>;
  findSessionByRefreshHash(refreshHash: string): Promise<SessionRecord | null>;
  rotateSession(
    oldSessionId: string,
    revokedAt: Date,
    next: NewSession,
  ): Promise<SessionRecord | null>;
  revokeSession(sessionId: string, at: Date): Promise<void>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
}

export interface EmailOtpMessage {
  to: string;
  code: string;
  expiresInMinutes: number;
}

export interface Mailer {
  sendEmailOtp(message: EmailOtpMessage): Promise<{ previewUrl?: string }>;
}

export interface AuthServiceConfig {
  allowedEmailDomains: string[];
  /** Key for OTP code hashes. */
  hashingSecret: string;
  /** Separate key for refresh-token hashes. */
  refreshHashingSecret: string;
  devOtpEcho: boolean;
  emailOtpTtlSeconds: number;
  phoneOtpTtlSeconds: number;
  maxOtpAttempts: number;
  resendCooldownSeconds: number;
  maxOtpPerHour: number;
  refreshTtlSeconds: number;
}

export class AuthError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
