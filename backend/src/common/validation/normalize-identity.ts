import { Transform, TransformFnParams } from 'class-transformer';

// Usernames and emails are stored lowercase, so every DTO that receives one
// (signup, login, profile updates, password reset) must normalize it the same
// way before it reaches the database.
export function normalizeIdentity(value: string): string {
  return value.trim().toLowerCase();
}

export function NormalizeIdentity() {
  return Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? normalizeIdentity(value) : value,
  );
}
