import "dotenv/config";
import { z } from "zod";

const isValidUrlWithProtocols = (value, allowedProtocols) => {
  try {
    const parsed = new URL(value);
    return allowedProtocols.includes(parsed.protocol);
  } catch {
    return false;
  }
};

const httpUrlSchema = z
  .string()
  .trim()
  .min(1, "is required")
  .refine(
    (value) => isValidUrlWithProtocols(value, ["http:", "https:"]),
    "must be a valid http or https URL",
  );

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, "is required")
  .refine(
    (value) => isValidUrlWithProtocols(value, ["postgres:", "postgresql:"]),
    "must be a valid postgres:// or postgresql:// URL",
  );

const envSchema = z.object({
  PORT: z.coerce
    .number()
    .int("must be an integer")
    .min(1, "must be between 1 and 65535")
    .max(65535, "must be between 1 and 65535")
    .default(5000),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  CLIENT_URL: httpUrlSchema,
  DATABASE_URL: postgresUrlSchema,
  // Optional at app runtime (required separately by database/migrate.js).
  DIRECT_DATABASE_URL: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    postgresUrlSchema.optional(),
  ),
  SESSION_SECRET: z.string().min(32, "must be at least 32 characters long"),
  SESSION_MAX_AGE: z.coerce
    .number()
    .int("must be an integer")
    .positive("must be a positive number of milliseconds")
    .default(86400000),
});

const formatValidationIssues = (issues) =>
  issues
    // Only report variable names and rule messages — never echo raw values/secrets.
    .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("\n");

const loadEnv = (rawEnv = process.env) => {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    console.error(
      `Invalid environment configuration:\n${formatValidationIssues(result.error.issues)}`,
    );
    process.exit(1);
  }

  return Object.freeze(result.data);
};

const env = loadEnv();

export { env, envSchema, loadEnv };
