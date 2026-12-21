import { Router } from "express";

import {
  login,
  logout,
  getMe,
  changePassword,
} from "../controllers/auth.controller.js";

import {
  loginSchema,
  changePasswordSchema,
} from "../validators/auth.validator.js";

import validate from "../middlewares/validate.middleware.js";
import { requireAuth } from "../middlewares/auth.middleware.js";

const router = Router();

// Login
router.post("/login", validate(loginSchema), login);

// Logout
router.post("/logout", logout);

// Get authenticated user
router.get("/me", requireAuth, getMe);

// Change password
router.patch(
  "/change-password",
  requireAuth,
  validate(changePasswordSchema),
  changePassword,
);

export default router;
