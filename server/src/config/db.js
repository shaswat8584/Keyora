import "dotenv/config";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

const connectDB = async () => {
  await pool.query("SELECT 1");
  console.log("PostgreSQL connected successfully");
};

pool.on("error", (error) => {
  console.error("Unexpected database error:", error.message);
});

export { pool, connectDB };
