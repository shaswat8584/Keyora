import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";

import AppError from "../utils/AppError.js";

import {
  findUserByEmail,
  findUserById,
  findUserCredentialsById,
  updatePassword,
} from "../models/user.model.js";

const SALT_ROUNDS = 12;

// Fallback hash for nonexistent or uninitialized accounts
const dummyHash = bcrypt.hash(randomUUID(), SALT_ROUNDS);

// Authenticate staff credentials
const loginUser = async ({ email, password }) => {
  const user = await findUserByEmail(email);

  const passwordHash =
    user && user.password_hash !== "!disabled"
      ? user.password_hash
      : await dummyHash;

  const isPasswordValid = await bcrypt.compare(password, passwordHash);

  if (!user || !user.is_active || !isPasswordValid) {
    throw new AppError("Invalid email or password", 401, "INVALID_CREDENTIALS");
  }

  // Return safe user information
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
};

// Get currently authenticated user
const getCurrentUser = async (userId) => {
  const user = await findUserById(userId);

  if (!user || !user.is_active) {
    throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    created_at: user.created_at,
  };
};

// Change authenticated user's password
const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await findUserCredentialsById(userId);

  if (!user || !user.is_active) {
    throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
  }

  // Verify current password
  const isPasswordValid = await bcrypt.compare(
    currentPassword,
    user.password_hash,
  );

  if (!isPasswordValid) {
    throw new AppError(
      "Current password is incorrect",
      400,
      "INVALID_CURRENT_PASSWORD",
    );
  }

  // Prevent password reuse
  if (currentPassword === newPassword) {
    throw new AppError(
      "New password must be different from current password",
      400,
      "PASSWORD_REUSE",
    );
  }

  // Hash new password
  const newPasswordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  // Update password and revoke stored sessions
  const updatedUser = await updatePassword(
    userId,
    user.password_hash,
    newPasswordHash,
  );

  if (!updatedUser) {
    throw new AppError(
      "Account credentials have changed. Please log in again",
      409,
      "CREDENTIALS_CHANGED",
    );
  }

  return {
    message: "Password changed successfully. Please log in again",
  };
};

export { loginUser, getCurrentUser, changePassword };
