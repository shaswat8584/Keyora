import "dotenv/config";
import { z } from "zod";

// Validate frontend origin
const isValidClientUrl = (value) => {
  try {
    const url = new URL(value);

    return /^https?:\/\/[^/?#@\s\\]+\/?$/i.test(value) && !!url.hostname;
  } catch {
    return false;
  }
};

// Validate PostgreSQL connection URL
const isValidPostgresUrl = (value) => {
  try {
    const url = new URL(value);

    return (
      /^postgres(ql)?:\/\//i.test(value) &&
      !!url.hostname &&
      /^\/[^/]+$/.test(url.pathname) &&
      decodeURIComponent(url.pathname.slice(1)).trim().length > 0 &&
      !value.includes("#")
    );
  } catch {
    return false;
  }
};

// HTTP URL schema
const httpUrlSchema = z
  .string()
  .trim()
  .refine(isValidClientUrl, "must be an HTTP or HTTPS origin")
  .transform((value) => new URL(value).origin);

// PostgreSQL URL schema
const postgresUrlSchema = z
  .string()
  .trim()
  .refine(
    isValidPostgresUrl,
    "must include a PostgreSQL host and database name",
  );

// Environment variable schema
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

  // Optional at runtime, required separately by the migration runner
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

// Format validation errors without exposing sensitive values
const formatValidationIssues = (issues) =>
  issues
    .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("\n");

// Load and validate environment variables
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

// Initialize validated configuration
const env = loadEnv();

export { env, envSchema, loadEnv };
