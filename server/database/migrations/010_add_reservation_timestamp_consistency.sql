-- Adds status-to-timestamp consistency rules for reservations without altering
-- previously applied migration 006_create_reservations.sql.
-- Existing constraints preserved:
--   * chk_reservations_actual_checkout_after_checkin (actual_check_out >= actual_check_in)
--   * excl_reservations_no_overlap (half-open daterange exclusion constraint)
--   * uq_reservations_one_checked_in_per_room (partial unique index)

ALTER TABLE reservations
  ADD CONSTRAINT chk_reservations_timestamp_status_consistency
  CHECK (
    (
      status IN ('confirmed', 'cancelled', 'no_show')
      AND actual_check_in IS NULL
      AND actual_check_out IS NULL
    )
    OR (
      status = 'checked_in'
      AND actual_check_in IS NOT NULL
      AND actual_check_out IS NULL
    )
    OR (
      status = 'checked_out'
      AND actual_check_in IS NOT NULL
      AND actual_check_out IS NOT NULL
    )
  );
