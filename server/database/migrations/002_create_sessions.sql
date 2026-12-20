-- Schema required by connect-pg-simple (see node_modules/connect-pg-simple/table.sql).
-- WITH (OIDS=FALSE) is omitted because it is a deprecated no-op in modern PostgreSQL.
-- IMPORTANT: Configure connect-pg-simple with tableName: "sessions" (its default is
-- "session") and createTableIfMissing: false since migrations manage this table.

CREATE TABLE "sessions" (
  "sid" VARCHAR NOT NULL COLLATE "default",
  "sess" JSON NOT NULL,
  "expire" TIMESTAMP(6) NOT NULL,

  CONSTRAINT "sessions_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
);

CREATE INDEX "IDX_sessions_expire" ON "sessions" ("expire");
