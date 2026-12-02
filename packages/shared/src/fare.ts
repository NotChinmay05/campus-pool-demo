import { APP_CONFIG_DEFAULTS, type VehicleType } from './constants';

export interface FareConfig {
  baseFare: number;
  minFare: number;
  maxFare: number;
  roundTo: number;
  ratesPerKm: Record<string, number>;
  fuelCostPaisePerKm: Record<string, number>;
  fuelCapMultiplier: number;
  autoBenchmarkPerKm: number;
  detourCompensationPerKm: number;
}

export interface FareInput {
  vehicleType: VehicleType;
  sharedDistanceM: number;
  detourM?: number;
}

export interface FareBreakdown {
  base: number;
  distance: number;
  detour: number;
  total: number;
  cap: number;
  sharedDistanceM: number;
  vehicleType: VehicleType;
}

const defaultConfig = APP_CONFIG_DEFAULTS.fare as unknown as FareConfig;

function roundTo(value: number, unit: number): number {
  if (unit <= 1) return Math.round(value);
  return Math.round(value / unit) * unit;
}

/**
 * Cost-sharing fare. All values are in integer paise.
 * fare_raw = base + rate * shared_km
 * fare_cap = fuel_cost * shared_km * cap_multiplier
 * fare = clamp(round(fare_raw), min, max(min, min(cap, max)))
 */
export function calculateFare(input: FareInput, config: FareConfig = defaultConfig): FareBreakdown {
  const km = Math.max(0, input.sharedDistanceM) / 1000;
  const rate = config.ratesPerKm[input.vehicleType] ?? 700;
  const base = config.baseFare;
  const distance = Math.round(rate * km);
  const detourM = Math.max(0, input.detourM ?? 0);
  // Only compensate meaningful detours (over 250 m), and only for the excess.
  const detour = detourM > 250 ? Math.round(((detourM - 250) / 1000) * config.detourCompensationPerKm) : 0;
  const raw = base + distance + detour;

  const fuelPerKm = config.fuelCostPaisePerKm[input.vehicleType] ?? 500;
  const cap = Math.round(fuelPerKm * km * config.fuelCapMultiplier);
  const upper = Math.max(config.minFare, Math.min(cap, config.maxFare));
  const total = Math.max(config.minFare, Math.min(roundTo(raw, config.roundTo), upper));

  return {
    base,
    distance,
    detour,
    total,
    cap,
    sharedDistanceM: Math.round(input.sharedDistanceM),
    vehicleType: input.vehicleType,
  };
}

export function estimateFareRange(distanceM: number, vehicleType: VehicleType = 'FOUR_WHEELER') {
  const fare = calculateFare({ vehicleType, sharedDistanceM: distanceM }).total;
  return {
    min: Math.max(defaultConfig.minFare, Math.round((fare * 0.88) / 100) * 100),
    max: Math.round((fare * 1.15) / 100) * 100,
    auto_comparison: Math.round((distanceM / 1000) * defaultConfig.autoBenchmarkPerKm),
    distance_m: Math.round(distanceM),
  };
}

export function formatMoney(minor: number, currency = 'INR'): string {
  return `${currency === 'INR' ? '₹' : currency + ' '}${(minor / 100).toFixed(2)}`;
}

export function benchmarkAutoFare(distanceM: number, config: FareConfig = defaultConfig): number {
  return Math.round((Math.max(0, distanceM) / 1000) * config.autoBenchmarkPerKm);
}

export function platformSplit(fare: number): { rider: number; platform: number } {
  const platform = Math.round((fare * APP_CONFIG_DEFAULTS.fare.platformFeePercent) / 100);
  return { rider: fare - platform, platform };
}
