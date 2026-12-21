import session from "express-session";
import connectPgSimple from "connect-pg-simple";

import { pool } from "./db.js";
import { env } from "./env.js";

const PgSession = connectPgSimple(session);

// PostgreSQL session store
const sessionStore = new PgSession({
  pool,
  tableName: "sessions",
  createTableIfMissing: false,
});

// Session middleware
const sessionMiddleware = session({
  store: sessionStore,
  name: "keyora.sid",
  secret: env.SESSION_SECRET,

  resave: false,
  saveUninitialized: false,

  cookie: {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: env.SESSION_MAX_AGE,
  },
});

export default sessionMiddleware;
