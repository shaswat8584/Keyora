import { pool } from "../config/db.js";

// Find user by email for authentication
const findUserByEmail = async (email) => {
  const result = await pool.query(
    `SELECT id, name, email, password_hash, role, is_active
     FROM users
     WHERE LOWER(email) = LOWER($1)`,
    [email.trim()],
  );

  return result.rows[0] ?? null;
};

// Find user by ID
const findUserById = async (id) => {
  const result = await pool.query(
    `SELECT id, name, email, role, is_active, created_at, updated_at
     FROM users
     WHERE id = $1`,
    [id],
  );

  return result.rows[0] ?? null;
};

// Find user credentials by ID for password verification
const findUserCredentialsById = async (id) => {
  const result = await pool.query(
    `SELECT id, password_hash, is_active
     FROM users
     WHERE id = $1`,
    [id],
  );

  return result.rows[0] ?? null;
};

// Create a new staff account
const createUser = async ({ name, email, passwordHash, role }) => {
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, email, role, is_active, created_at`,
    [name.trim(), email.trim().toLowerCase(), passwordHash, role],
  );

  return result.rows[0];
};

// Get all staff accounts
const getAllUsers = async () => {
  const result = await pool.query(
    `SELECT id, name, email, role, is_active, created_at, updated_at
     FROM users
     ORDER BY created_at DESC, id DESC`,
  );

  return result.rows;
};

// Update staff role
const updateUserRole = async (id, role) => {
  const result = await pool.query(
    `UPDATE users
     SET role = $1
     WHERE id = $2
     RETURNING id, name, email, role, is_active, updated_at`,
    [role, id],
  );

  return result.rows[0] ?? null;
};

// Activate or deactivate staff account
const updateUserStatus = async (id, isActive) => {
  const result = await pool.query(
    `UPDATE users
     SET is_active = $1
     WHERE id = $2
     RETURNING id, name, email, role, is_active, updated_at`,
    [isActive, id],
  );

  return result.rows[0] ?? null;
};

// Update password and invalidate existing sessions
const updatePassword = async (id, oldHash, newHash) => {
  const result = await pool.query(
    `WITH updated_user AS (
       UPDATE users
       SET password_hash = $1
       WHERE id = $2
       AND password_hash = $3
       AND is_active = TRUE
       RETURNING id, updated_at
     ),
     deleted_sessions AS (
       DELETE FROM sessions
       WHERE sess->>'userId' IN (
         SELECT id::text FROM updated_user
       )
     )
     SELECT id, updated_at FROM updated_user`,
    [newHash, id, oldHash],
  );

  return result.rows[0] ?? null;
};

export {
  findUserByEmail,
  findUserById,
  findUserCredentialsById,
  createUser,
  getAllUsers,
  updateUserRole,
  updateUserStatus,
  updatePassword,
};
