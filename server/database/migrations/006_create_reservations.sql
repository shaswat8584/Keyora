-- Reservations linking guests, rooms, and the staff member who created them.
-- btree_gist enables combining UUID equality (=) with daterange overlap (&&)
-- inside a single GiST exclusion constraint.
--
-- Service-layer rules (cross-table, cannot be enforced with simple CHECK constraints):
--   * Verify guest_count <= room_types.max_occupancy for the assigned room.
--   * Verify room operational_status = 'active' before creating/checking in.
--   * Verify room housekeeping_status = 'clean' before check-in (unless overridden by manager).
--   * Enforce valid status transitions (e.g., confirmed -> checked_in -> checked_out)
--     and populate actual_check_in / actual_check_out accordingly.
--   * Verify created_by belongs to an active user authorized to book (manager/receptionist).
--   * Snapshot room_types.base_price into nightly_rate at booking time so later
--     price edits do not alter historical reservations.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference VARCHAR(32) NOT NULL,
  guest_id UUID NOT NULL,
  room_id UUID NOT NULL,
  created_by UUID NOT NULL,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  guest_count INTEGER NOT NULL,
  nightly_rate NUMERIC(10, 2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
  actual_check_in TIMESTAMPTZ,
  actual_check_out TIMESTAMPTZ,
  special_requests TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_reservations_booking_reference UNIQUE (booking_reference),
  CONSTRAINT fk_reservations_guest
    FOREIGN KEY (guest_id) REFERENCES guests (id) ON DELETE RESTRICT,
  CONSTRAINT fk_reservations_room
    FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE RESTRICT,
  CONSTRAINT fk_reservations_created_by
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT chk_reservations_booking_reference_not_blank
    CHECK (BTRIM(booking_reference) <> ''),
  CONSTRAINT chk_reservations_valid_dates
    CHECK (check_out_date > check_in_date),
  CONSTRAINT chk_reservations_guest_count_positive
    CHECK (guest_count > 0),
  CONSTRAINT chk_reservations_nightly_rate_non_negative
    CHECK (nightly_rate >= 0),
  CONSTRAINT chk_reservations_status
    CHECK (status IN ('confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show')),
  CONSTRAINT chk_reservations_actual_checkout_after_checkin
    CHECK (
      actual_check_out IS NULL
      OR actual_check_in IS NULL
      OR actual_check_out >= actual_check_in
    ),
  -- Half-open range '[)' allows same-day checkout and check-in on the boundary date.
  CONSTRAINT excl_reservations_no_overlap
    EXCLUDE USING gist (
      room_id WITH =,
      daterange(check_in_date, check_out_date, '[)') WITH &&
    )
    WHERE (status IN ('confirmed', 'checked_in'))
);

-- Extra safety net guaranteeing at most one currently checked-in stay per room.
CREATE UNIQUE INDEX uq_reservations_one_checked_in_per_room
  ON reservations (room_id)
  WHERE (status = 'checked_in');

CREATE INDEX idx_reservations_guest_id ON reservations (guest_id);
CREATE INDEX idx_reservations_room_id ON reservations (room_id);
CREATE INDEX idx_reservations_created_by ON reservations (created_by);
CREATE INDEX idx_reservations_status ON reservations (status);
CREATE INDEX idx_reservations_dates ON reservations (check_in_date, check_out_date);

CREATE TRIGGER trg_reservations_updated_at
  BEFORE UPDATE ON reservations
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
