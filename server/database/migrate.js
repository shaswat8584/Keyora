import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/config/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, "migrations");

// Arbitrary constant identifying Keyora's migration lock in PostgreSQL.
const MIGRATION_LOCK_ID = 84729103;

const extractMigrationNumber = (filename) => {
  const match = /^(\d+)_/.exec(filename);
  return match ? Number.parseInt(match[1], 10) : Number.POSITIVE_INFINITY;
};

const compareMigrationFilenames = (a, b) => {
  const numA = extractMigrationNumber(a);
  const numB = extractMigrationNumber(b);

  if (numA !== numB) {
    return numA - numB;
  }

  return a.localeCompare(b);
};

const ensureMigrationsTable = async (client) => {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
};

const getMigrationFiles = async (migrationsDir) => {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort(compareMigrationFilenames);
};

const runMigrations = async ({
  dbPool = pool,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
} = {}) => {
  if (!process.env.DATABASE_URL && dbPool === pool) {
    throw new Error("DATABASE_URL is not set in environment variables.");
  }

  let client;
  let lockAcquired = false;

  try {
    client = await dbPool.connect();

    // Fail fast if another migration process already holds the lock.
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

    const files = await getMigrationFiles(migrationsDir);
    if (files.length === 0) {
      console.log("No migration files found.");
      return { applied: [], skipped: [] };
    }

    const appliedResult = await client.query(
      "SELECT filename FROM schema_migrations",
    );
    const appliedSet = new Set(appliedResult.rows.map((row) => row.filename));

    const applied = [];
    const skipped = [];

    for (const filename of files) {
      if (appliedSet.has(filename)) {
        console.log(`[skip] ${filename} (already applied)`);
        skipped.push(filename);
        continue;
      }

      const filePath = path.join(migrationsDir, filename);
      const sql = await fs.readFile(filePath, "utf8");

      if (!sql.trim()) {
        throw new Error(`Migration file "${filename}" is empty.`);
      }

      console.log(`[run]  ${filename}`);

      let inTransaction = false;
      try {
        await client.query("BEGIN");
        inTransaction = true;

        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1)",
          [filename],
        );

        await client.query("COMMIT");
        inTransaction = false;

        console.log(`[done] ${filename}`);
        applied.push(filename);
      } catch (error) {
        if (inTransaction) {
          try {
            await client.query("ROLLBACK");
            console.error(`[rollback] ${filename} rolled back successfully.`);
          } catch (rollbackError) {
            console.error(
              `[rollback-error] Failed to roll back ${filename}:`,
              rollbackError.message,
            );
          }
        }

        throw new Error(`Migration "${filename}" failed: ${error.message}`, {
          cause: error,
        });
      }
    }

    console.log(
      `Migrations complete: ${applied.length} applied, ${skipped.length} skipped.`,
    );
    return { applied, skipped };
  } finally {
    if (client) {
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

      client.release();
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
  runMigrations()
    .catch((error) => {
      console.error("Migration failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}

export { compareMigrationFilenames, runMigrations };
