import bcrypt from "bcrypt";
import { password } from "@inquirer/prompts";
import { z } from "zod";

import { pool } from "../src/config/db.js";

const MANAGER_EMAIL = "manager@example.com";
const SALT_ROUNDS = 12;

// Password validation
const passwordSchema = z
  .string()
  .min(15, "Password must contain at least 15 characters")
  .refine((value) => value.trim().length > 0, {
    message: "Password cannot contain only spaces",
  })
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password must not exceed 72 bytes",
  });

const setupManager = async () => {
  try {
    console.log("\nKeyora — Manager Setup\n");

    // Find the seeded manager
    const result = await pool.query(
      `SELECT id, name, email, is_active,
              password_hash = '!disabled' AS uninitialized
       FROM users
       WHERE LOWER(email) = LOWER($1)
       AND role = 'manager'`,
      [MANAGER_EMAIL],
    );

    const manager = result.rows[0];

    if (!manager) {
      console.error("Manager account not found.");
      process.exitCode = 1;
      return;
    }

    // Prevent accidental password overwrite
    if (manager.is_active || !manager.uninitialized) {
      console.log("Manager account is already initialized.");
      console.log("No changes made.");
      return;
    }

    console.log(`Manager: ${manager.name}`);
    console.log(`Email: ${manager.email}\n`);

    // Prompt for password
    const newPassword = await password({
      message: "Enter password:",
      mask: "*",
      validate: (value) => {
        const validation = passwordSchema.safeParse(value);

        if (!validation.success) {
          return validation.error.issues[0].message;
        }

        return true;
      },
    });

    // Confirm password
    await password({
      message: "Confirm password:",
      mask: "*",
      validate: (value) => value === newPassword || "Passwords do not match",
    });

    // Hash password
    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

    // Activate manager account
    const updateResult = await pool.query(
      `UPDATE users
       SET password_hash = $1,
           is_active = TRUE
       WHERE id = $2
       AND role = 'manager'
       AND LOWER(email) = LOWER($3)
       AND is_active = FALSE
       AND password_hash = '!disabled'
       RETURNING id, name, email`,
      [passwordHash, manager.id, MANAGER_EMAIL],
    );

    if (updateResult.rowCount !== 1) {
      console.error("Account state changed. No changes made.");
      process.exitCode = 1;
      return;
    }

    console.log("\nManager account activated successfully.");
  } catch (error) {
    if (error.name === "ExitPromptError") {
      console.log("\nManager setup cancelled.");
      process.exitCode = 1;
      return;
    }

    console.error("Manager setup failed.", error.code || error.name);
    process.exitCode = 1;
  } finally {
    await pool.end();
    console.log("Database connection pool closed.");
  }
};

setupManager();
