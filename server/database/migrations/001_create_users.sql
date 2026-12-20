-- Creates the shared trigger function that automatically keeps updated_at
-- current on tables that attach it, plus the staff users table.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_users_name_not_blank CHECK (BTRIM(name) <> ''),
  CONSTRAINT chk_users_email_not_blank CHECK (BTRIM(email) <> ''),
  CONSTRAINT chk_users_password_hash_not_blank CHECK (BTRIM(password_hash) <> ''),
  CONSTRAINT chk_users_role CHECK (role IN ('manager', 'receptionist', 'housekeeper'))
);

-- Case-insensitive uniqueness so Alice@hotel.com and alice@hotel.com cannot both exist.
CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email));
CREATE INDEX idx_users_role_active ON users (role, is_active);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
