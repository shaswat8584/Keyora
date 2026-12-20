-- Room categories/tiers (e.g., Standard, Deluxe, Suite) and pricing defaults.

CREATE TABLE room_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  description TEXT,
  base_price NUMERIC(10, 2) NOT NULL,
  max_occupancy INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_room_types_name_not_blank CHECK (BTRIM(name) <> ''),
  CONSTRAINT chk_room_types_base_price_non_negative CHECK (base_price >= 0),
  CONSTRAINT chk_room_types_max_occupancy_positive CHECK (max_occupancy > 0)
);

CREATE UNIQUE INDEX uq_room_types_name_lower ON room_types (LOWER(name));

CREATE TRIGGER trg_room_types_updated_at
  BEFORE UPDATE ON room_types
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
