import { afterEach, describe, expect, it, vi } from "vitest";

const validEnv = vi.hoisted(() => ({
  PORT: "5000",
  NODE_ENV: "test",
  CLIENT_URL: "http://localhost:5173",
  DATABASE_URL: "postgresql://user:pass@ep-test-pooler.aws.neon.tech/keyora",
  SESSION_SECRET: "a".repeat(32),
  SESSION_MAX_AGE: "86400000",
}));

vi.hoisted(() => {
  Object.assign(process.env, validEnv);
});

import { env, envSchema, loadEnv } from "./env.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("env configuration", () => {
  it("exports a frozen validated env object with defaults", () => {
    expect(Object.isFrozen(env)).toBe(true);
    expect(env.PORT).toBe(5000);
    expect(env.CLIENT_URL).toBe(validEnv.CLIENT_URL);
  });

  it("applies default PORT, NODE_ENV, and SESSION_MAX_AGE when omitted", () => {
    const parsed = envSchema.parse({
      CLIENT_URL: validEnv.CLIENT_URL,
      DATABASE_URL: validEnv.DATABASE_URL,
      SESSION_SECRET: validEnv.SESSION_SECRET,
    });

    expect(parsed.PORT).toBe(5000);
    expect(parsed.NODE_ENV).toBe("development");
    expect(parsed.SESSION_MAX_AGE).toBe(86400000);
    expect(parsed.DIRECT_DATABASE_URL).toBeUndefined();
  });

  it("treats blank DIRECT_DATABASE_URL as undefined and validates non-empty ones", () => {
    const blank = envSchema.parse({
      CLIENT_URL: validEnv.CLIENT_URL,
      DATABASE_URL: validEnv.DATABASE_URL,
      DIRECT_DATABASE_URL: "   ",
      SESSION_SECRET: validEnv.SESSION_SECRET,
    });
    expect(blank.DIRECT_DATABASE_URL).toBeUndefined();

    const invalid = envSchema.safeParse({
      CLIENT_URL: validEnv.CLIENT_URL,
      DATABASE_URL: validEnv.DATABASE_URL,
      DIRECT_DATABASE_URL: "http://not-postgres",
      SESSION_SECRET: validEnv.SESSION_SECRET,
    });
    expect(invalid.success).toBe(false);
  });

  it("exits with code 1 on invalid env without exposing secret values", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`EXIT_${code}`);
    });

    const shortSecret = "super_secret_too_short";
    expect(() =>
      loadEnv({
        CLIENT_URL: "ftp://bad-protocol",
        DATABASE_URL: "not-a-url",
        SESSION_SECRET: shortSecret,
      }),
    ).toThrow("EXIT_1");

    const logged = errorSpy.mock.calls.flat().join("\n");
    expect(logged).toContain("CLIENT_URL");
    expect(logged).toContain("DATABASE_URL");
    expect(logged).toContain("SESSION_SECRET");
    expect(logged).not.toContain(shortSecret);
  });
});
