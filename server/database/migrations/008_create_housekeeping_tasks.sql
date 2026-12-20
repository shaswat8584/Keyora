-- Housekeeping work queue linked to rooms and optionally assigned to staff.
--
-- Service-layer rules (cross-table):
--   * Verify assigned_to (when provided) belongs to an active user with role 'housekeeper'.
--   * Keep rooms.housekeeping_status synchronized in the same DB transaction when
--     a task starts ('cleaning') or completes ('clean').
--   * Enforce valid task status transitions and set started_at / completed_at.

CREATE TABLE housekeeping_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL,
  assigned_to UUID,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  priority VARCHAR(20) NOT NULL DEFAULT 'normal',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,

  CONSTRAINT fk_housekeeping_tasks_room
    FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE RESTRICT,
  CONSTRAINT fk_housekeeping_tasks_assigned_to
    FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_housekeeping_tasks_status
    CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT chk_housekeeping_tasks_priority
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  CONSTRAINT chk_housekeeping_tasks_completed_after_started
    CHECK (
      completed_at IS NULL
      OR started_at IS NULL
      OR completed_at >= started_at
    )
);

-- Prevents multiple active (pending or in_progress) tasks for the same room.
CREATE UNIQUE INDEX uq_housekeeping_tasks_one_active_per_room
  ON housekeeping_tasks (room_id)
  WHERE (status IN ('pending', 'in_progress'));

CREATE INDEX idx_housekeeping_tasks_room_id ON housekeeping_tasks (room_id);
CREATE INDEX idx_housekeeping_tasks_assigned_to
  ON housekeeping_tasks (assigned_to)
  WHERE assigned_to IS NOT NULL;
CREATE INDEX idx_housekeeping_tasks_status_priority
  ON housekeeping_tasks (status, priority);
