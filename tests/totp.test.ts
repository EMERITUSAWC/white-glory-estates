import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, hotp, otpauthUri, totpCode, verifyTotp } from "@/lib/auth/totp";

// RFC 6238 appendix B, SHA-1, secret "12345678901234567890", 8 digits.
const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");
const RFC_VECTORS: [number, string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

describe("base32 (RFC 4648)", () => {
  it("encodes and decodes the RFC test strings without padding", () => {
    const cases: [string, string][] = [["f", "MY"], ["fo", "MZXQ"], ["foo", "MZXW6"], ["foob", "MZXW6YQ"], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI"]];
    for (const [plain, enc] of cases) {
      expect(base32Encode(Buffer.from(plain))).toBe(enc);
      expect(base32Decode(enc).toString()).toBe(plain);
    }
  });
  it("accepts lower case, spaces and padding when decoding", () => {
    expect(base32Decode("mzxw 6ytb oi======").toString()).toBe("foobar");
  });
  it("rejects characters outside the alphabet", () => {
    expect(() => base32Decode("MZXW1")).toThrow();
  });
});

describe("TOTP (RFC 6238)", () => {
  it("matches every SHA-1 test vector", () => {
    for (const [seconds, expected] of RFC_VECTORS) {
      expect(totpCode(RFC_SECRET, seconds * 1000, { digits: 8 })).toBe(expected);
    }
  });
  it("matches the RFC 4226 HOTP vectors", () => {
    const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    expected.forEach((code, counter) => expect(hotp(RFC_SECRET, counter, 6)).toBe(code));
  });
  it("gives a six digit code by default, keeping leading zeros", () => {
    expect(totpCode(RFC_SECRET, 1111111109 * 1000)).toBe("081804");
  });
});

describe("verifyTotp", () => {
  const now = 1_700_000_000_000;
  const step = Math.floor(now / 1000 / 30);

  it("accepts the current code and reports its step", () => {
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), now)).toEqual({ ok: true, step });
  });
  it("accepts one step either side for clock drift, but not two", () => {
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), now)).toEqual({ ok: true, step: step - 1 });
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 30_000), now)).toEqual({ ok: true, step: step + 1 });
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 90_000), now).ok).toBe(false);
  });
  it("refuses a step that was already used", () => {
    const code = totpCode(RFC_SECRET, now);
    expect(verifyTotp(RFC_SECRET, code, now, { lastUsedStep: step }).ok).toBe(false);
    expect(verifyTotp(RFC_SECRET, code, now, { lastUsedStep: step - 1 }).ok).toBe(true);
  });
  it("ignores spaces and refuses wrong length or non digits", () => {
    const code = totpCode(RFC_SECRET, now);
    expect(verifyTotp(RFC_SECRET, `${code.slice(0, 3)} ${code.slice(3)}`, now).ok).toBe(true);
    expect(verifyTotp(RFC_SECRET, "12345", now).ok).toBe(false);
    expect(verifyTotp(RFC_SECRET, "abcdef", now).ok).toBe(false);
    expect(verifyTotp(RFC_SECRET, "", now).ok).toBe(false);
  });
});

describe("otpauthUri", () => {
  it("builds a standard URI with the issuer in two places", () => {
    const uri = otpauthUri({ secret: Buffer.from("foobar"), account: "esi@whiteglory.test", issuer: "White Glory" });
    expect(uri).toBe("otpauth://totp/White%20Glory:esi%40whiteglory.test?secret=MZXW6YTBOI&issuer=White%20Glory&algorithm=SHA1&digits=6&period=30");
  });
});
