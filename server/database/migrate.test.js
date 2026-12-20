import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeChecksum,
  getDirectDatabaseUrl,
  loadAndValidateMigrations,
  runMigrations,
} from "./migrate.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REAL_MIGRATIONS_DIR = path.join(__dirname, "migrations");

const TEST_DIRECT_URL =
  "postgresql://user:pass@ep-test.us-east-1.aws.neon.tech/keyora_test?sslmode=require";

const tempDirs = [];

const createTempMigrationsDir = async (files) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "keyora-migrate-test-"));
  tempDirs.push(dir);

  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, "utf8");
  }

  return dir;
};

const createMockClient = ({
  locked = true,
  appliedRows = [],
  failOnSqlContains = null,
} = {}) => {
  const queries = [];
  let connected = false;
  let ended = false;
  let unlocked = false;

  const client = {
    async connect() {
      connected = true;
    },
    async query(sql, params) {
      queries.push({ sql, params });

      if (sql.includes("pg_try_advisory_lock")) {
        return { rows: [{ locked }] };
      }

      if (sql.includes("pg_advisory_unlock")) {
        unlocked = true;
        return { rows: [{ pg_advisory_unlock: true }] };
      }

      if (sql.includes("SELECT filename, checksum FROM schema_migrations")) {
        return { rows: appliedRows };
      }

      if (failOnSqlContains && sql.includes(failOnSqlContains)) {
        throw new Error("Simulated SQL failure");
      }

      return { rows: [] };
    },
    async end() {
      ended = true;
    },
  };

  return {
    client,
    queries,
    state: () => ({ connected, ended, unlocked }),
  };
};

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("DIRECT_DATABASE_URL validation", () => {
  it("fails clearly when DIRECT_DATABASE_URL is missing", async () => {
    const clientFactory = vi.fn();

    await expect(
      runMigrations({ env: {}, clientFactory }),
    ).rejects.toThrow(/DIRECT_DATABASE_URL is missing/);

    expect(clientFactory).not.toHaveBeenCalled();
  });

  it("fails when DIRECT_DATABASE_URL is blank or invalid", () => {
    expect(() => getDirectDatabaseUrl({ DIRECT_DATABASE_URL: "   " })).toThrow(
      /DIRECT_DATABASE_URL is missing/,
    );
    expect(() =>
      getDirectDatabaseUrl({ DIRECT_DATABASE_URL: "not-a-url" }),
    ).toThrow(/not a valid PostgreSQL connection URL/);
  });

  it("warns without exposing credentials when using a pooled Neon URL", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pooledUrl =
      "postgresql://secret_user:secret_pass@ep-test-pooler.us-east-1.aws.neon.tech/keyora?sslmode=require";

    expect(getDirectDatabaseUrl({ DIRECT_DATABASE_URL: pooledUrl })).toBe(
      pooledUrl,
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).not.toContain("secret_pass");
    expect(warnSpy.mock.calls[0][0]).not.toContain("secret_user");
  });
});

describe("migration filename validation and ordering", () => {
  it("executes migrations in numerical order and stores SHA-256 checksums", async () => {
    const dir = await createTempMigrationsDir({
      "10_third.sql": "CREATE TABLE third (id INT);",
      "002_second.sql": "CREATE TABLE second (id INT);",
      "1_first.sql": "CREATE TABLE first (id INT);",
    });

    const mock = createMockClient();
    const result = await runMigrations({
      env: { DIRECT_DATABASE_URL: TEST_DIRECT_URL },
      migrationsDir: dir,
      clientFactory: () => mock.client,
    });

    expect(result).toEqual({
      applied: ["1_first.sql", "002_second.sql", "10_third.sql"],
      skipped: [],
    });

    const insertQueries = mock.queries.filter((q) =>
      q.sql.includes("INSERT INTO schema_migrations"),
    );
    expect(insertQueries).toHaveLength(3);
    expect(insertQueries[0].params).toEqual([
      "1_first.sql",
      computeChecksum("CREATE TABLE first (id INT);"),
    ]);
    expect(mock.state()).toEqual({
      connected: true,
      ended: true,
      unlocked: true,
    });
  });

  it("rejects duplicate migration numbers including zero-padded equivalents", async () => {
    const dir = await createTempMigrationsDir({
      "001_create_users.sql": "CREATE TABLE users (id INT);",
      "1_create_admins.sql": "CREATE TABLE admins (id INT);",
    });

    await expect(loadAndValidateMigrations(dir)).rejects.toThrow(
      /Duplicate migration number 1/,
    );
  });

  it.each([
    "create_users.sql",
    "001-create-users.sql",
    "001_CreateUsers.sql",
    "001_.sql",
  ])("rejects invalid migration filename %s", async (invalidName) => {
    const dir = await createTempMigrationsDir({
      [invalidName]: "SELECT 1;",
    });

    await expect(loadAndValidateMigrations(dir)).rejects.toThrow(
      /Invalid migration filename/,
    );
  });

  it("validates all repository migrations (001 through 011) in order", async () => {
    const migrations = await loadAndValidateMigrations(REAL_MIGRATIONS_DIR);
    expect(migrations.map((m) => m.filename)).toEqual([
      "001_create_users.sql",
      "002_create_sessions.sql",
      "003_create_room_types.sql",
      "004_create_rooms.sql",
      "005_create_guests.sql",
      "006_create_reservations.sql",
      "007_create_payments.sql",
      "008_create_housekeeping_tasks.sql",
      "009_create_audit_logs.sql",
      "010_add_reservation_timestamp_consistency.sql",
      "011_add_housekeeping_timestamp_consistency.sql",
    ]);
  });
});

describe("migration integrity and execution safety", () => {
  it("skips previously applied migrations with matching checksums", async () => {
    const firstSql = "CREATE TABLE first (id INT);";
    const secondSql = "CREATE TABLE second (id INT);";
    const dir = await createTempMigrationsDir({
      "001_first.sql": firstSql,
      "002_second.sql": secondSql,
    });

    const mock = createMockClient({
      appliedRows: [
        { filename: "001_first.sql", checksum: computeChecksum(firstSql) },
      ],
    });

    const result = await runMigrations({
      env: { DIRECT_DATABASE_URL: TEST_DIRECT_URL },
      migrationsDir: dir,
      clientFactory: () => mock.client,
    });

    expect(result).toEqual({
      applied: ["002_second.sql"],
      skipped: ["001_first.sql"],
    });
    expect(mock.queries.some((q) => q.sql === firstSql)).toBe(false);
    expect(mock.queries.some((q) => q.sql === secondSql)).toBe(true);
    expect(mock.state()).toEqual({
      connected: true,
      ended: true,
      unlocked: true,
    });
  });

  it("stops on checksum mismatch before applying any pending migrations", async () => {
    const dir = await createTempMigrationsDir({
      "001_first.sql": "CREATE TABLE first (id INT, modified TEXT);",
      "002_second.sql": "CREATE TABLE second (id INT);",
    });

    const mock = createMockClient({
      appliedRows: [
        {
          filename: "001_first.sql",
          checksum: computeChecksum("CREATE TABLE first (id INT);"),
        },
      ],
    });

    await expect(
      runMigrations({
        env: { DIRECT_DATABASE_URL: TEST_DIRECT_URL },
        migrationsDir: dir,
        clientFactory: () => mock.client,
      }),
    ).rejects.toThrow(/Checksum mismatch for applied migration "001_first\.sql"/);

    expect(mock.queries.some((q) => q.sql === "BEGIN")).toBe(false);
    expect(mock.state()).toEqual({
      connected: true,
      ended: true,
      unlocked: true,
    });
  });

  it("refuses to silently trust or overwrite missing historical checksums", async () => {
    const dir = await createTempMigrationsDir({
      "001_first.sql": "CREATE TABLE first (id INT);",
      "002_second.sql": "CREATE TABLE second (id INT);",
    });

    const mock = createMockClient({
      appliedRows: [{ filename: "001_first.sql", checksum: null }],
    });

    await expect(
      runMigrations({
        env: { DIRECT_DATABASE_URL: TEST_DIRECT_URL },
        migrationsDir: dir,
        clientFactory: () => mock.client,
      }),
    ).rejects.toThrow(/applied without a checksum/);

    expect(
      mock.queries.some((q) => q.sql.includes("UPDATE schema_migrations")),
    ).toBe(false);
    expect(mock.queries.some((q) => q.sql === "BEGIN")).toBe(false);
    expect(mock.state()).toEqual({
      connected: true,
      ended: true,
      unlocked: true,
    });
  });

  it("rolls back a failing migration, stops later ones, and cleans up", async () => {
    const dir = await createTempMigrationsDir({
      "001_first.sql": "CREATE TABLE first (id INT);",
      "002_second.sql": "CREATE TABLE broken (id INT);",
      "003_third.sql": "CREATE TABLE third (id INT);",
    });

    const mock = createMockClient({ failOnSqlContains: "CREATE TABLE broken" });

    await expect(
      runMigrations({
        env: { DIRECT_DATABASE_URL: TEST_DIRECT_URL },
        migrationsDir: dir,
        clientFactory: () => mock.client,
      }),
    ).rejects.toThrow(/Migration "002_second\.sql" failed: Simulated SQL failure/);

    expect(mock.queries.filter((q) => q.sql === "COMMIT")).toHaveLength(1);
    expect(mock.queries.filter((q) => q.sql === "ROLLBACK")).toHaveLength(1);
    expect(
      mock.queries.some((q) => q.sql.includes("CREATE TABLE third")),
    ).toBe(false);
    expect(mock.state()).toEqual({
      connected: true,
      ended: true,
      unlocked: true,
    });
  });

  it("fails fast when advisory lock cannot be acquired and closes without unlocking", async () => {
    const dir = await createTempMigrationsDir({
      "001_first.sql": "CREATE TABLE first (id INT);",
    });

    const mock = createMockClient({ locked: false });

    await expect(
      runMigrations({
        env: { DIRECT_DATABASE_URL: TEST_DIRECT_URL },
        migrationsDir: dir,
        clientFactory: () => mock.client,
      }),
    ).rejects.toThrow(/Another migration run is already in progress/);

    expect(mock.queries.some((q) => q.sql === "BEGIN")).toBe(false);
    expect(mock.state()).toEqual({
      connected: true,
      ended: true,
      unlocked: false,
    });
  });
});
