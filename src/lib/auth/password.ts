import { hash, verify } from "@node-rs/argon2";

// Argon2id parameters follow the OWASP minimum (19 MiB, 2 passes, 1 lane).
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTIONS);
}

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain);
  } catch {
    return false;
  }
}

export function passwordProblem(plain: string): string | null {
  if (plain.length < 12) return "Use at least 12 characters.";
  if (plain.length > 200) return "Use fewer than 200 characters.";
  if (/^(.)\1+$/.test(plain)) return "Choose a less repetitive password.";
  return null;
}
