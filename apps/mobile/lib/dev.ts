import { config } from './config';

/** Development-only convenience: show OTP codes returned by the demo server. */
export const isDev = __DEV__;

export const campus = {
  lat: config.campusLat,
  lng: config.campusLng,
  delta: 0.03,
};
