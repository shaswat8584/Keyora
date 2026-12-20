-- Adds status-to-timestamp consistency rules for housekeeping_tasks without
-- altering previously applied migration 008_create_housekeeping_tasks.sql.
-- Existing constraints preserved:
--   * chk_housekeeping_tasks_completed_after_started (completed_at >= started_at)
--   * uq_housekeeping_tasks_one_active_per_room (partial unique index)

ALTER TABLE housekeeping_tasks
  ADD CONSTRAINT chk_housekeeping_tasks_timestamp_status_consistency
  CHECK (
    (
      status = 'pending'
      AND started_at IS NULL
      AND completed_at IS NULL
    )
    OR (
      status = 'in_progress'
      AND started_at IS NOT NULL
      AND completed_at IS NULL
    )
    OR (
      status = 'completed'
      AND started_at IS NOT NULL
      AND completed_at IS NOT NULL
    )
    OR (
      status = 'cancelled'
      AND completed_at IS NULL
    )
  );
