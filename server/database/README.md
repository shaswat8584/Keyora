# Keyora Database Migrations

Keyora manages its PostgreSQL schema with plain, forward-only SQL files executed by a small custom runner (`database/migrate.js`) — no ORM is used.

## Architecture

```text
server/database/
├── migrations/
│   ├── 001_create_users.sql
│   ├── 002_create_sessions.sql
│   ├── 003_create_room_types.sql
│   ├── 004_create_rooms.sql
│   ├── 005_create_guests.sql
│   ├── 006_create_reservations.sql
│   ├── 007_create_payments.sql
│   ├── 008_create_housekeeping_tasks.sql
│   ├── 009_create_audit_logs.sql
│   ├── 010_add_reservation_timestamp_consistency.sql
│   └── 011_add_housekeeping_timestamp_consistency.sql
├── seeds/
├── migrate.js
├── migrate.test.js
└── README.md
```

When `npm run migrate` executes, `migrate.js`:

1. Validates `DIRECT_DATABASE_URL` (fails immediately if missing or malformed).
2. Loads every `.sql` file in `migrations/`, validates its filename (`<number>_<lowercase_snake_case>.sql`), rejects duplicate numeric prefixes and empty files, sorts numerically, and computes each file's SHA-256 checksum.
3. Opens **one dedicated `pg.Client`** connection using `DIRECT_DATABASE_URL` (keeping the Express app's pooled `src/config/db.js` untouched).
4. Acquires a session-level PostgreSQL advisory lock (`pg_try_advisory_lock(84729103)`) so concurrent migration runs fail fast instead of racing.
5. Ensures `schema_migrations` exists (and safely adds a nullable `checksum` column if an older table lacked one, leaving historical rows untouched).
6. Verifies every already-applied migration's stored checksum before applying any new file.
7. Runs each pending migration and its `INSERT INTO schema_migrations` record inside a single `BEGIN` / `COMMIT` transaction, rolling back on error.
8. Releases the advisory lock (if acquired) and closes the client in `finally`.

Migrations never run automatically on Express server startup.

## Pooled vs. Direct Neon Connections

Neon provides two connection strings for the same database:

- **Pooled (`DATABASE_URL`, hostname includes `-pooler`)**: Routes queries through PgBouncer in transaction pooling mode. Ideal for the Express app (`src/config/db.js`) handling many short HTTP requests. **Do not use it for migrations**, because session-level advisory locks (`pg_try_advisory_lock`) are not guaranteed to stay on the same backend session across statements.
- **Direct (`DIRECT_DATABASE_URL`, no `-pooler`)**: Connects directly to PostgreSQL. Used **exclusively** by `database/migrate.js` so the advisory lock and every migration query stay on the same database session.

## Environment Variables

Copy `server/.env.example` to `server/.env` and fill in both Neon URLs (available in your Neon dashboard under **Connection Details** — toggle **Pooled connection** on/off):

```env
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:5173

# Pooled Neon connection string used by the Express application
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/DATABASE?sslmode=require

# Direct (non-pooled) Neon connection string used ONLY for migrations
DIRECT_DATABASE_URL=postgresql://USER:PASSWORD@HOST.REGION.aws.neon.tech/DATABASE?sslmode=require
```

Never commit `.env` or paste credentials into logs or code.

## Running Migrations

From `server/`:

```bash
npm run migrate
```

Re-running `npm run migrate` is safe: previously applied migrations with matching checksums are skipped.

## How Checksums Work

- Each migration file's content is normalized from CRLF (`\r\n`) to LF (`\n`) and hashed with SHA-256 via Node's built-in `crypto` module.
- Checksums are stored in `schema_migrations.checksum`.
- On every run, all previously applied files are verified **before** any pending migration executes:
  - **Mismatch**: Stops immediately. Do not edit applied migrations — revert the edit and create a new numbered migration instead.
  - **Missing checksum (`NULL`)**: If you had an older `schema_migrations` table without the `checksum` column, the runner refuses to silently trust or overwrite historical rows. Verify each file manually against your live schema, then backfill its verified hash in Neon SQL Editor:

    ```bash
    # Print the SHA-256 hash (matching migrate.js normalization) for a file
    node --input-type=module -e "import fs from 'node:fs'; import { computeChecksum } from './database/migrate.js'; console.log(computeChecksum(fs.readFileSync('database/migrations/001_create_users.sql', 'utf8')));"
    ```

    ```sql
    UPDATE schema_migrations
    SET checksum = '<verified-sha256>'
    WHERE filename = '001_create_users.sql' AND checksum IS NULL;
    ```

## Creating Future Migrations

1. Add a new file in `server/database/migrations/` using the next sequential number and lowercase snake_case, e.g.:
   `012_add_guest_id_document.sql`
2. Write forward-only, non-destructive raw SQL. Never reuse a migration number (e.g., `001_` and `1_` are rejected as duplicates) and never edit a file that has already been applied.
3. Run `npm run migrate` from `server/`.

## Handling Failed Migrations

- Each migration runs inside its own PostgreSQL transaction (`BEGIN` / `COMMIT`). If a statement fails, the runner executes `ROLLBACK`, logs the error, stops before later migrations, releases the lock, and closes the connection.
- Previously committed migrations remain applied.
- Fix the cause in the failing **unapplied** migration file (or fix bad existing data if a new constraint check rejected legacy rows), then re-run `npm run migrate`.
- If a run exits with `"Another migration run is already in progress"`, wait for the other process to finish before retrying.

## Verifying Tables and Constraints in Neon SQL Editor

```sql
-- 1. Applied migrations and checksums
SELECT id, filename, checksum, applied_at
FROM schema_migrations
ORDER BY id;

-- 2. All application tables
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

-- 3. Confirm btree_gist extension (required for reservation overlap exclusion)
SELECT extname, extversion
FROM pg_extension
WHERE extname = 'btree_gist';

-- 4. Inspect constraints (including timestamp consistency and exclusion constraints)
SELECT conrelid::regclass AS table_name, conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype IN ('c', 'x', 'f', 'u')
ORDER BY table_name, contype, conname;

-- 5. Verify partial unique indexes and GiST index
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;
```

## Running Migration Tests

Tests use Vitest with mocked database clients and temporary directories — they never connect to Neon:

```bash
cd server
npm test
```

Or run only the migration test file:

```bash
cd server
npx vitest run database/migrate.test.js
```
