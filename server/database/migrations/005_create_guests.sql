-- Guest directory. Email is optional and intentionally not unique so guests
-- sharing an email or walk-ins without one can still be recorded.

CREATE TABLE guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(30) NOT NULL,
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_guests_name_not_blank CHECK (BTRIM(name) <> ''),
  CONSTRAINT chk_guests_phone_not_blank CHECK (BTRIM(phone) <> ''),
  CONSTRAINT chk_guests_email_not_blank CHECK (email IS NULL OR BTRIM(email) <> '')
);

CREATE INDEX idx_guests_email_lower ON guests (LOWER(email)) WHERE email IS NOT NULL;
CREATE INDEX idx_guests_phone ON guests (phone);
CREATE INDEX idx_guests_name ON guests (name);

CREATE TRIGGER trg_guests_updated_at
  BEFORE UPDATE ON guests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
