import type { PrismaClient } from '@prisma/client';
import { APP_CONFIG_DEFAULTS } from '@campus-pool/shared';
import { env } from '../config.js';

type ConfigKey = 'matching' | 'service' | 'fare' | 'verification';

const defaults: Record<ConfigKey, Record<string, unknown>> = {
  matching: { ...APP_CONFIG_DEFAULTS.matching },
  service: {
    ...APP_CONFIG_DEFAULTS.service,
    campusLat: env.campusLat,
    campusLng: env.campusLng,
    campusRadiusM: env.campusRadiusM,
    campusAnchored: env.campusAnchored,
  },
  fare: { ...APP_CONFIG_DEFAULTS.fare },
  verification: { ...APP_CONFIG_DEFAULTS.verification },
};

function deepMerge<T extends Record<string, unknown>>(base: T, override: unknown): T {
  if (!override || typeof override !== 'object' || Array.isArray(override)) return { ...base };
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override as Record<string, unknown>)) {
    const current = out[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      current &&
      typeof current === 'object' &&
      !Array.isArray(current)
    ) {
      out[key] = deepMerge(current as Record<string, unknown>, value);
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

export class ConfigService {
  private cache = new Map<string, { value: unknown; version: number }>();
  private loaded = false;

  constructor(private readonly prisma: PrismaClient) {}

  async load(): Promise<void> {
    const rows = await this.prisma.config.findMany();
    this.cache.clear();
    for (const row of rows) this.cache.set(row.key, { value: row.value, version: row.version });
    this.loaded = true;
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.load();
  }

  async get<T extends Record<string, unknown>>(key: ConfigKey): Promise<T> {
    await this.ensureLoaded();
    const base = defaults[key] ?? {};
    const row = this.cache.get(key);
    return deepMerge({ ...base } as T, row?.value);
  }

  async getMatching() {
    return this.get<{
      radiusM: number;
      radiusMinM: number;
      radiusMaxM: number;
      timeMarginS: number;
      maxWalkM: number;
      minSharedM: number;
      topK: number;
      decisionTimeoutS: number;
      requestWindowS: number;
      safetyGapNodes: number;
      detourTimeCapS: number;
      scoreEpsilonM: number;
      pairSelection: 'strict' | 'relaxed';
      adaptiveRadius: boolean;
    }>('matching');
  }

  async getService() {
    return this.get<{
      campusLat: number;
      campusLng: number;
      campusRadiusM: number;
      campusAnchored: boolean;
      cityRadiusM: number;
    }>('service');
  }

  async getFare() {
    return this.get<{
      currency: string;
      baseFare: number;
      minFare: number;
      maxFare: number;
      roundTo: number;
      ratesPerKm: Record<string, number>;
      fuelCostPaisePerKm: Record<string, number>;
      fuelCapMultiplier: number;
      autoBenchmarkPerKm: number;
      platformFeePercent: number;
      riderSharePercent: number;
      detourCompensationPerKm: number;
    }>('fare');
  }

  async getVerification() {
    return this.get<{
      autoApprove: boolean;
      autoApproveSamplePercent: number;
      registryRequired: boolean;
    }>('verification');
  }

  async getRaw(key: string): Promise<{ value: unknown; version: number; updatedAt: Date | null }> {
    await this.ensureLoaded();
    const row = await this.prisma.config.findUnique({ where: { key } });
    if (!row) {
      const fallback = defaults[key as ConfigKey];
      return { value: fallback ?? null, version: 0, updatedAt: null };
    }
    return { value: row.value, version: row.version, updatedAt: row.updatedAt };
  }

  async set(key: string, value: unknown, changedBy: string): Promise<void> {
    const existing = await this.prisma.config.findUnique({ where: { key } });
    const row = await this.prisma.config.upsert({
      where: { key },
      create: { key, value: value as object, version: 1, changedBy },
      update: { value: value as object, version: (existing?.version ?? 0) + 1, changedBy },
    });
    this.cache.set(key, { value: row.value, version: row.version });
  }

  async allPublic() {
    const [matching, service, fare, verification] = await Promise.all([
      this.getMatching(),
      this.getService(),
      this.getFare(),
      this.getVerification(),
    ]);
    return {
      collegeName: env.collegeName,
      collegeEmailDomain: env.collegeEmailDomain,
      service,
      matching: {
        radiusM: matching.radiusM,
        timeMarginS: matching.timeMarginS,
        requestWindowS: matching.requestWindowS,
        topK: matching.topK,
        maxWalkM: matching.maxWalkM,
      },
      fare,
      verification: { autoApprove: verification.autoApprove },
      currency: 'INR',
      features: {
        simulatedPayments: true,
        maskedCalls: 'demo',
        faceMatch: 'simulated',
        recurringRides: false,
      },
    };
  }
}
