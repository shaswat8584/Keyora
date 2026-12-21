import { promisify } from "node:util";

import {
  loginUser,
  changePassword as changeUserPassword,
} from "../services/auth.service.js";

import { env } from "../config/env.js";

// Regenerate session
const regenerateSession = async (req) => {
  await promisify(req.session.regenerate).call(req.session);
};

// Save session
const saveSession = async (req) => {
  await promisify(req.session.save).call(req.session);
};

// Destroy session and clear cookie
const destroySession = async (req, res) => {
  await promisify(req.session.destroy).call(req.session);

  res.clearCookie("keyora.sid", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
};

// POST /api/auth/login
const login = async (req, res) => {
  const user = await loginUser(req.body);

  // Prevent session fixation
  await regenerateSession(req);

  // Store authenticated user ID
  req.session.userId = user.id;

  // Persist session in PostgreSQL
  await saveSession(req);

  return res.status(200).json({
    success: true,
    message: "Login successful",
    data: user,
  });
};

// POST /api/auth/logout
const logout = async (req, res) => {
  await destroySession(req, res);

  return res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
};

// GET /api/auth/me
const getMe = (req, res) => {
  return res.status(200).json({
    success: true,
    data: req.user,
  });
};

// PATCH /api/auth/change-password
const changePassword = async (req, res) => {
  const result = await changeUserPassword(req.user.id, req.body);

  // Terminate current session
  await destroySession(req, res);

  return res.status(200).json({
    success: true,
    message: result.message,
  });
};

export { login, logout, getMe, changePassword };
