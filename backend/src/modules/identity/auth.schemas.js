/**
 * Request shapes for the sign-in routes.
 * All objects are `.strict()`: unknown fields (for example "role" or "status") are rejected, so a
 * client can never choose its own role.
 */
import { z } from 'zod';
import { DEVICE_KEY_PATTERN } from './device.rules.js';

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._]{3,50}$/, 'Use 3-50 characters: letters, numbers, dots or underscores.');

// Where the codes go.
const email = z.email().trim().toLowerCase().max(400);

// The length rules for passwords are checked by the password service (they depend on config).
const password = z.string().min(1).max(200);

const clientType = z.enum(['WEB', 'MOBILE']).default('WEB');

// 32 random bytes in base64url, made by the app and kept in its secure storage (slice E1).
const deviceKey = z.string().regex(DEVICE_KEY_PATTERN, 'Send the 43-character device key the app keeps in secure storage.');

export const registerBodySchema = z
  .object({
    username,
    password,
    // Required since slice E1: sign-in codes are sent to this address.
    email,
  })
  .strict();

export const loginBodySchema = z
  .object({
    username,
    password,
    clientType,
    // MOBILE only: browsers get their device key in the HttpOnly bions_device cookie instead.
    deviceKey: deviceKey.optional(),
    deviceLabel: z.string().trim().min(1).max(60).optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.clientType === 'MOBILE' && !body.deviceKey) {
      ctx.addIssue({ code: 'custom', path: ['deviceKey'], message: 'The app must send its device key.' });
    }
    if (body.clientType === 'WEB' && body.deviceKey) {
      ctx.addIssue({ code: 'custom', path: ['deviceKey'], message: 'Browsers keep the device key in a cookie; do not send it.' });
    }
  });

const challengeId = z.string().regex(DEVICE_KEY_PATTERN, 'Send the challengeId from the answer before.');
const code = z.string().regex(/^[0-9]{6}$/, 'The code has 6 digits.');

export const verifyCodeBodySchema = z
  .object({
    challengeId,
    code,
    // The same device key as in the login request (MOBILE); browsers send the cookie.
    deviceKey: deviceKey.optional(),
  })
  .strict();

export const changePasswordBodySchema = z.object({ currentPassword: password, newPassword: password }).strict();

export const forgotPasswordBodySchema = z.object({ email }).strict();

export const resetPasswordBodySchema = z.object({ challengeId, code, newPassword: password }).strict();

export const emptyBodySchema = z.object({}).strict();

// Web clients send nothing (the cookie carries the token). Mobile clients send the token here.
export const refreshBodySchema = z
  .object({
    refreshToken: z.string().min(20).max(200).optional(),
  })
  .strict();
