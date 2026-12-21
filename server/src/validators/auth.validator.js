import { z } from "zod";

// Email validation
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email address")
  .max(255, "Email must not exceed 255 characters");

// Existing password validation
const passwordSchema = z
  .string()
  .min(1, "Password is required")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password must not exceed 72 bytes",
  });

// New password validation
const newPasswordSchema = z
  .string()
  .min(15, "Password must contain at least 15 characters")
  .refine((value) => value.trim().length > 0, {
    message: "Password cannot contain only spaces",
  })
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password must not exceed 72 bytes",
  });

// Login validation
const loginSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
});

// Change password validation
const changePasswordSchema = z
  .strictObject({
    currentPassword: passwordSchema,
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
  });

export { loginSchema, changePasswordSchema, emailSchema, newPasswordSchema };
