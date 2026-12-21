import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";

import { env } from "./config/env.js";
import sessionMiddleware from "./config/session.js";

import authRoutes from "./routes/auth.routes.js";

import { notFound, errorHandler } from "./middlewares/error.middleware.js";

const app = express();

// Security middleware
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
  }),
);

// Request logging
if (env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

// Body parsers
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Session middleware
app.use(sessionMiddleware);

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Keyora API is running",
  });
});

// API routes
app.use("/api/auth", authRoutes);

// Unknown routes
app.use(notFound);

// Global error handler
app.use(errorHandler);

export default app;
