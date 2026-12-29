import { JwtService } from '@nestjs/jwt';
import type { Response } from 'express';

export const SESSION_COOKIE = 'access_token';

export interface JwtPayload {
  userId: number;
  username: string;
  // Copy of user.tokenVersion when the token was issued. Tokens issued before
  // this field existed have none and count as version 0.
  tokenVersion?: number;
}

export function signSessionToken(
  jwtService: JwtService,
  user: { id: number; username: string; tokenVersion: number },
): Promise<string> {
  const payload: JwtPayload = {
    userId: user.id,
    username: user.username,
    tokenVersion: user.tokenVersion,
  };
  return jwtService.signAsync(payload);
}

export function setSessionCookie(response: Response, token: string) {
  response.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24,
  });
}

// A token is only valid while the user still exists and its version matches:
// changing or resetting the password bumps the version, revoking older tokens.
export function isTokenCurrent(
  payload: JwtPayload,
  currentVersion: number | null,
): boolean {
  return (
    currentVersion !== null && (payload.tokenVersion ?? 0) === currentVersion
  );
}
