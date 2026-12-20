-- Physical hotel rooms linked to room_types.
-- Service-layer note:
--   * Deactivating/maintaining a room with active or upcoming reservations must
--     be validated in the service layer.

CREATE TABLE rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_number VARCHAR(20) NOT NULL,
  room_type_id UUID NOT NULL,
  floor INTEGER NOT NULL,
  housekeeping_status VARCHAR(20) NOT NULL DEFAULT 'clean',
  operational_status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT fk_rooms_room_type
    FOREIGN KEY (room_type_id) REFERENCES room_types (id) ON DELETE RESTRICT,
  CONSTRAINT chk_rooms_room_number_not_blank CHECK (BTRIM(room_number) <> ''),
  CONSTRAINT chk_rooms_housekeeping_status
    CHECK (housekeeping_status IN ('clean', 'dirty', 'cleaning')),
  CONSTRAINT chk_rooms_operational_status
    CHECK (operational_status IN ('active', 'maintenance', 'out_of_service'))
);

CREATE UNIQUE INDEX uq_rooms_room_number_lower ON rooms (LOWER(room_number));
CREATE INDEX idx_rooms_room_type_id ON rooms (room_type_id);
CREATE INDEX idx_rooms_status ON rooms (operational_status, housekeeping_status);
CREATE INDEX idx_rooms_floor ON rooms (floor);

CREATE TRIGGER trg_rooms_updated_at
  BEFORE UPDATE ON rooms
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
