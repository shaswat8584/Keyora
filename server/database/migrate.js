import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, "migrations");

// Arbitrary constant identifying Keyora's migration lock in PostgreSQL.
const MIGRATION_LOCK_ID = 84729103;
const MIGRATION_FILENAME_PATTERN = /^(\d+)_([a-z0-9_]+)\.sql$/;

const computeChecksum = (sqlContent) =>
  crypto
    .createHash("sha256")
    // Normalize CRLF -> LF so checksums match across Windows and Unix checkouts.
    .update(sqlContent.replaceAll("\r\n", "\n"), "utf8")
    .digest("hex");

const parseMigrationFilename = (filename) => {
  const match = MIGRATION_FILENAME_PATTERN.exec(filename);
  if (!match) {
    throw new Error(
      `Invalid migration filename "${filename}". Expected format: <number>_<lowercase_snake_case>.sql (e.g., 001_create_users.sql).`,
    );
  }

  return Number.parseInt(match[1], 10);
};

const loadAndValidateMigrations = async (migrationsDir) => {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFilenames = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name);

  const seenNumbers = new Map();
  const parsed = sqlFilenames.map((filename) => {
    const number = parseMigrationFilename(filename);

    if (seenNumbers.has(number)) {
      throw new Error(
        `Duplicate migration number ${number}: "${seenNumbers.get(number)}" and "${filename}".`,
      );
    }

    seenNumbers.set(number, filename);
    return { number, filename };
  });

  parsed.sort((a, b) => a.number - b.number);

  const migrations = [];
  for (const { number, filename } of parsed) {
    const filePath = path.join(migrationsDir, filename);
    const sql = await fs.readFile(filePath, "utf8");

    if (!sql.trim()) {
      throw new Error(`Migration file "${filename}" is empty.`);
    }

    migrations.push({
      number,
      filename,
      sql,
      checksum: computeChecksum(sql),
    });
  }

  return migrations;
};

const getDirectDatabaseUrl = (env = process.env) => {
  const rawUrl = env.DIRECT_DATABASE_URL?.trim();

  if (!rawUrl) {
    throw new Error(
      "DIRECT_DATABASE_URL is missing. Set your direct (non-pooled) PostgreSQL connection string in .env before running migrations.",
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(
      "DIRECT_DATABASE_URL is not a valid PostgreSQL connection URL.",
    );
  }

  if (parsedUrl.hostname.includes("-pooler")) {
    console.warn(
      "Warning: DIRECT_DATABASE_URL appears to use a pooled Neon endpoint (-pooler). Session-level advisory locks require a direct Neon connection.",
    );
  }

  return rawUrl;
};

const createMigrationClient = (connectionString) =>
  new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
  });

const ensureMigrationsTable = async (client) => {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      checksum VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Legacy safety: keep existing rows untouched with NULL checksum instead of
  // silently inventing or overwriting historical checksums.
  await client.query(`
    ALTER TABLE schema_migrations
    ADD COLUMN IF NOT EXISTS checksum VARCHAR(64);
  `);
};

const runMigrations = async ({
  env = process.env,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  clientFactory = createMigrationClient,
} = {}) => {
  const connectionString = getDirectDatabaseUrl(env);
  const migrations = await loadAndValidateMigrations(migrationsDir);

  if (migrations.length === 0) {
    console.log("No migration files found.");
    return { applied: [], skipped: [] };
  }

  const client = clientFactory(connectionString);
  let connected = false;
  let lockAcquired = false;

  try {
    await client.connect();
    connected = true;

    // Session-level lock on a single dedicated connection prevents concurrent runs.
    const lockResult = await client.query(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [MIGRATION_LOCK_ID],
    );
    lockAcquired = lockResult.rows[0]?.locked === true;

    if (!lockAcquired) {
      throw new Error(
        "Another migration run is already in progress. Please try again later.",
      );
    }

    await ensureMigrationsTable(client);

    const appliedResult = await client.query(
      "SELECT filename, checksum FROM schema_migrations",
    );
    const appliedMap = new Map(
      appliedResult.rows.map((row) => [row.filename, row.checksum]),
    );

    // Verify all previously applied migrations before running any pending ones.
    const pending = [];
    const skipped = [];

    for (const migration of migrations) {
      if (!appliedMap.has(migration.filename)) {
        pending.push(migration);
        continue;
      }

      const storedChecksum = appliedMap.get(migration.filename);
      if (!storedChecksum || !String(storedChecksum).trim()) {
        throw new Error(
          `Migration "${migration.filename}" was previously applied without a checksum. Verify its contents manually and backfill its SHA-256 checksum before continuing.`,
        );
      }

      if (storedChecksum !== migration.checksum) {
        throw new Error(
          `Checksum mismatch for applied migration "${migration.filename}". Expected ${storedChecksum}, found ${migration.checksum}. Never edit applied migrations; create a new numbered migration instead.`,
        );
      }

      console.log(`[skip] ${migration.filename} (already applied, verified)`);
      skipped.push(migration.filename);
    }

    const applied = [];

    for (const migration of pending) {
      console.log(`[run]  ${migration.filename}`);

      let inTransaction = false;
      try {
        await client.query("BEGIN");
        inTransaction = true;

        await client.query(migration.sql);
        await client.query(
          "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)",
          [migration.filename, migration.checksum],
        );

        await client.query("COMMIT");
        inTransaction = false;

        console.log(`[done] ${migration.filename}`);
        applied.push(migration.filename);
      } catch (error) {
        if (inTransaction) {
          try {
            await client.query("ROLLBACK");
            console.error(
              `[rollback] ${migration.filename} rolled back successfully.`,
            );
          } catch (rollbackError) {
            console.error(
              `[rollback-error] Failed to roll back ${migration.filename}:`,
              rollbackError.message,
            );
          }
        }

        throw new Error(
          `Migration "${migration.filename}" failed: ${error.message}`,
          { cause: error },
        );
      }
    }

    console.log(
      `Migrations complete: ${applied.length} applied, ${skipped.length} skipped.`,
    );
    return { applied, skipped };
  } finally {
    if (connected) {
      if (lockAcquired) {
        try {
          await client.query("SELECT pg_advisory_unlock($1)", [
            MIGRATION_LOCK_ID,
          ]);
        } catch (unlockError) {
          console.error(
            "Warning: Failed to release migration advisory lock:",
            unlockError.message,
          );
        }
      }

      try {
        await client.end();
      } catch (endError) {
        console.error(
          "Warning: Failed to close migration database client:",
          endError.message,
        );
      }
    }
  }
};

const isDirectExecution = () => {
  if (!process.argv[1]) return false;

  const invoked = path.resolve(process.argv[1]);
  const current = path.resolve(__filename);
  return process.platform === "win32"
    ? invoked.toLowerCase() === current.toLowerCase()
    : invoked === current;
};

if (isDirectExecution()) {
  runMigrations().catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  });
}

export {
  computeChecksum,
  getDirectDatabaseUrl,
  loadAndValidateMigrations,
  parseMigrationFilename,
  runMigrations,
};
