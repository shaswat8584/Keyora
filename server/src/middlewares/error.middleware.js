import { ZodError } from "zod";
import AppError from "../utils/AppError.js";
import { env } from "../config/env.js";

// PostgreSQL error mapping
const databaseErrors = {
  23505: {
    statusCode: 409,
    code: "DUPLICATE_ENTRY",
    message: "A record with this value already exists",
  },
  23503: {
    statusCode: 409,
    code: "FOREIGN_KEY_VIOLATION",
    message: "A related record is missing or still in use",
  },
  23502: {
    statusCode: 400,
    code: "MISSING_REQUIRED_FIELD",
    message: "A required field is missing",
  },
  23514: {
    statusCode: 400,
    code: "CHECK_CONSTRAINT_VIOLATION",
    message: "Provided data violates a validation rule",
  },
  "22P02": {
    statusCode: 400,
    code: "INVALID_DATA_FORMAT",
    message: "Invalid data format",
  },
  "23P01": {
    statusCode: 409,
    code: "EXCLUSION_VIOLATION",
    message: "The requested operation conflicts with an existing record",
  },
};

// Handle unknown routes
const notFound = (req, res, next) => {
  next(new AppError("Route not found", 404, "ROUTE_NOT_FOUND"));
};

// Global error handler
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  let statusCode = 500;
  let code = "INTERNAL_SERVER_ERROR";
  let message = "Something went wrong";
  let errors;

  // Custom application errors
  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
  }

  // Zod validation errors
  else if (err instanceof ZodError) {
    statusCode = 400;
    code = "VALIDATION_ERROR";
    message = "Validation failed";

    errors = err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
  }

  // Invalid JSON request body
  else if (err.type === "entity.parse.failed") {
    statusCode = 400;
    code = "INVALID_JSON";
    message = "Invalid JSON request body";
  }

  // Request body too large
  else if (err.type === "entity.too.large") {
    statusCode = 413;
    code = "PAYLOAD_TOO_LARGE";
    message = "Request body is too large";
  }

  // Unsupported character set
  else if (err.type === "charset.unsupported") {
    statusCode = 415;
    code = "UNSUPPORTED_CHARSET";
    message = "Unsupported request character set";
  }

  // Unsupported content encoding
  else if (err.type === "encoding.unsupported") {
    statusCode = 415;
    code = "UNSUPPORTED_ENCODING";
    message = "Unsupported request content encoding";
  }

  // Room booking conflict
  else if (
    err.code === "23P01" &&
    err.constraint === "excl_reservations_no_overlap"
  ) {
    statusCode = 409;
    code = "ROOM_UNAVAILABLE";
    message = "Room is already booked for the selected dates";
  }

  // PostgreSQL errors
  else if (Object.hasOwn(databaseErrors, err.code)) {
    const dbError = databaseErrors[err.code];

    statusCode = dbError.statusCode;
    code = dbError.code;
    message = dbError.message;
  }

  // Server-side error logging
  if (statusCode >= 500) {
    console.error({
      method: req.method,
      path: req.path,
      code,
      name: err.name,
      ...(env.NODE_ENV === "development" && {
        stack: err.stack?.split("\n").slice(1),
      }),
    });
  }

  return res.status(statusCode).json({
    success: false,
    code,
    message,
    ...(errors && { errors }),
  });
};

export { notFound, errorHandler };
