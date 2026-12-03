import { z } from 'zod';

/** Shared auth/profile contracts: the API, mobile app and admin console all use these. */

export const genderSchema = z.enum(['MALE', 'FEMALE', 'OTHER']);
export type Gender = z.infer<typeof genderSchema>;

export const userStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const otpChannelSchema = z.enum(['EMAIL', 'PHONE']);
export type OtpChannel = z.infer<typeof otpChannelSchema>;

/** Trims and lowercases an email so the domain check is case-insensitive. */
export const emailAddressSchema = z
  .string()
  .trim()
  .transform((value) => value.toLowerCase())
  .pipe(z.string().max(254).email('Enter a valid email address'));

/** Removes spacing and punctuation before validating the subscriber number. */
export function normalizePhone(value: string): string {
  return value.replace(/[\s\-().]/g, '');
}

const normalizedPhonePattern = /^\+?[1-9]\d{7,14}$/;

export const phoneSchema = z
  .string()
  .trim()
  .min(8, 'Enter a valid phone number')
  .max(20, 'Enter a valid phone number')
  .transform(normalizePhone)
  .pipe(z.string().regex(normalizedPhonePattern, 'Enter a valid phone number'));

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');

export const emailOtpRequestSchema = z.object({ email: emailAddressSchema });
export type EmailOtpRequest = z.infer<typeof emailOtpRequestSchema>;

export const emailOtpVerifySchema = z.object({
  email: emailAddressSchema,
  code: otpCodeSchema,
});
export type EmailOtpVerify = z.infer<typeof emailOtpVerifySchema>;

export const phoneOtpRequestSchema = z.object({ phone: phoneSchema });
export type PhoneOtpRequest = z.infer<typeof phoneOtpRequestSchema>;

export const phoneOtpVerifySchema = z.object({
  phone: phoneSchema,
  code: otpCodeSchema,
});
export type PhoneOtpVerify = z.infer<typeof phoneOtpVerifySchema>;

export const refreshRequestSchema = z.object({
  refreshToken: z.string().min(20, 'Refresh token is missing'),
});
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const otpRequestResponseSchema = z.object({
  ok: z.literal(true),
  expiresInSeconds: z.number().int().positive(),
  resendAfterSeconds: z.number().int().nonnegative(),
  /** Present only when DEV_OTP_ECHO=true; the UI labels it as development-only. */
  devCode: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export type OtpRequestResponse = z.infer<typeof otpRequestResponseSchema>;

export const profileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  emailVerified: z.boolean(),
  phone: z.string().nullable(),
  phoneVerified: z.boolean(),
  name: z.string().nullable(),
  gender: genderSchema.nullable(),
  department: z.string().nullable(),
  status: userStatusSchema,
  isAdmin: z.boolean(),
  isDemo: z.boolean(),
  createdAt: z.string().datetime(),
});
export type Profile = z.infer<typeof profileSchema>;

export const authSessionSchema = z.object({
  accessToken: z.string().min(20),
  refreshToken: z.string().min(20),
  accessExpiresInS: z.number().int().positive(),
  user: profileSchema,
});
export type AuthSession = z.infer<typeof authSessionSchema>;

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty').max(80).optional(),
    gender: genderSchema.nullable().optional(),
    department: z.string().trim().min(1, 'Department cannot be empty').max(80).nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Provide at least one field to update',
  });
export type UpdateProfile = z.infer<typeof updateProfileSchema>;

export const logoutResponseSchema = z.object({ ok: z.literal(true) });
export type LogoutResponse = z.infer<typeof logoutResponseSchema>;

export const adminLoginRequestSchema = z.object({
  email: emailAddressSchema,
  password: z.string().min(1, 'Enter your password').max(200),
});
export type AdminLoginRequest = z.infer<typeof adminLoginRequestSchema>;

export const adminLoginResponseSchema = z.object({
  accessToken: z.string().min(20),
  accessExpiresInS: z.number().int().positive(),
  admin: profileSchema,
});
export type AdminLoginResponse = z.infer<typeof adminLoginResponseSchema>;

export const adminUserListResponseSchema = z.object({
  users: z.array(profileSchema),
});
export type AdminUserListResponse = z.infer<typeof adminUserListResponseSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
