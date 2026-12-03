import { randomUUID } from 'node:crypto';
import type {
  AuthStore,
  NewOtpChallenge,
  NewSession,
  OtpChallengeRecord,
  ProfilePatch,
  SessionRecord,
  UserRecord,
} from '../../src/auth/types.js';

/** In-memory AuthStore for API tests; implements the same contract as Prisma. */
export class MemoryAuthStore implements AuthStore {
  readonly users: UserRecord[] = [];
  readonly challenges: OtpChallengeRecord[] = [];
  readonly sessions: SessionRecord[] = [];

  async findUserById(id: string): Promise<UserRecord | null> {
    return this.users.find((user) => user.id === id) ?? null;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return this.users.find((user) => user.email === email) ?? null;
  }

  async findUserByPhone(phone: string): Promise<UserRecord | null> {
    return this.users.find((user) => user.phone === phone) ?? null;
  }

  async createUser(email: string): Promise<UserRecord> {
    if (this.users.some((user) => user.email === email)) {
      throw new Error('duplicate email');
    }
    const user: UserRecord = {
      id: randomUUID(),
      email,
      emailVerifiedAt: null,
      phone: null,
      phoneVerifiedAt: null,
      name: null,
      gender: null,
      department: null,
      status: 'ACTIVE',
      isAdmin: false,
      isDemo: false,
      passwordHash: null,
      createdAt: new Date(),
    };
    this.users.push(user);
    return user;
  }

  async markEmailVerified(userId: string, at: Date): Promise<UserRecord> {
    const user = this.requireUser(userId);
    user.emailVerifiedAt = at;
    return user;
  }

  async setPhone(userId: string, phone: string, at: Date): Promise<UserRecord> {
    const user = this.requireUser(userId);
    user.phone = phone;
    user.phoneVerifiedAt = at;
    return user;
  }

  async updateProfile(userId: string, patch: ProfilePatch): Promise<UserRecord> {
    const user = this.requireUser(userId);
    if (patch.name !== undefined) user.name = patch.name;
    if (patch.gender !== undefined) user.gender = patch.gender;
    if (patch.department !== undefined) user.department = patch.department;
    return user;
  }

  async listUsers(): Promise<UserRecord[]> {
    return [...this.users].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async invalidateActiveChallenges(
    channel: OtpChallengeRecord['channel'],
    target: string,
    at: Date,
  ): Promise<void> {
    for (const challenge of this.challenges) {
      if (challenge.channel === channel && challenge.target === target && !challenge.consumedAt) {
        challenge.consumedAt = at;
      }
    }
  }

  async createOtpChallenge(input: NewOtpChallenge): Promise<OtpChallengeRecord> {
    const challenge: OtpChallengeRecord = {
      id: randomUUID(),
      channel: input.channel,
      target: input.target,
      codeHash: input.codeHash,
      expiresAt: input.expiresAt,
      attempts: 0,
      consumedAt: null,
      createdAt: input.createdAt,
    };
    this.challenges.push(challenge);
    return challenge;
  }

  async findLatestChallenge(
    channel: OtpChallengeRecord['channel'],
    target: string,
  ): Promise<OtpChallengeRecord | null> {
    const matches = this.challenges
      .filter(
        (challenge) =>
          challenge.channel === channel && challenge.target === target && !challenge.consumedAt,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }

  async incrementChallengeAttempts(id: string): Promise<number> {
    const challenge = this.challenges.find((candidate) => candidate.id === id);
    if (!challenge) throw new Error('challenge not found');
    challenge.attempts += 1;
    return challenge.attempts;
  }

  async consumeChallenge(id: string, at: Date): Promise<void> {
    const challenge = this.challenges.find((candidate) => candidate.id === id);
    if (!challenge) throw new Error('challenge not found');
    challenge.consumedAt = at;
  }

  async latestChallengeAt(
    channel: OtpChallengeRecord['channel'],
    target: string,
  ): Promise<Date | null> {
    const matches = this.challenges
      .filter((challenge) => challenge.channel === channel && challenge.target === target)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0]?.createdAt ?? null;
  }

  async countChallengesSince(
    channel: OtpChallengeRecord['channel'],
    target: string,
    since: Date,
  ): Promise<number> {
    return this.challenges.filter(
      (challenge) =>
        challenge.channel === channel &&
        challenge.target === target &&
        challenge.createdAt.getTime() >= since.getTime(),
    ).length;
  }

  async createSession(input: NewSession): Promise<SessionRecord> {
    const session: SessionRecord = {
      id: randomUUID(),
      userId: input.userId,
      familyId: input.familyId,
      refreshHash: input.refreshHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      rotatedFrom: input.rotatedFrom,
      createdAt: new Date(),
    };
    this.sessions.push(session);
    return session;
  }

  async findSessionById(sessionId: string): Promise<SessionRecord | null> {
    return this.sessions.find((session) => session.id === sessionId) ?? null;
  }

  async findSessionByRefreshHash(refreshHash: string): Promise<SessionRecord | null> {
    return this.sessions.find((session) => session.refreshHash === refreshHash) ?? null;
  }

  async rotateSession(
    oldSessionId: string,
    revokedAt: Date,
    next: NewSession,
  ): Promise<SessionRecord | null> {
    const old = this.sessions.find((session) => session.id === oldSessionId);
    if (!old || old.revokedAt) return null;
    old.revokedAt = revokedAt;
    const session: SessionRecord = {
      id: randomUUID(),
      userId: next.userId,
      familyId: next.familyId,
      refreshHash: next.refreshHash,
      expiresAt: next.expiresAt,
      revokedAt: null,
      rotatedFrom: next.rotatedFrom,
      createdAt: new Date(),
    };
    this.sessions.push(session);
    return session;
  }

  async revokeSession(sessionId: string, at: Date): Promise<void> {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    if (session && !session.revokedAt) session.revokedAt = at;
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    for (const session of this.sessions) {
      if (session.familyId === familyId && !session.revokedAt) session.revokedAt = at;
    }
  }

  private requireUser(userId: string): UserRecord {
    const user = this.users.find((candidate) => candidate.id === userId);
    if (!user) throw new Error('user not found');
    return user;
  }
}
