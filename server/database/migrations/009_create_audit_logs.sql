-- Append-only audit trail for important user and system actions.
-- entity_id intentionally has no foreign key because it references rows across
-- multiple tables identified by entity_type (e.g., 'reservation', 'payment').
--
-- Service-layer rules:
--   * Never store passwords, session IDs, tokens, or raw card numbers in metadata.
--   * Write audit log entries inside the same DB transaction as the audited action.
--   * Treat audit_logs as append-only (do not expose update/delete endpoints).

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT fk_audit_logs_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_audit_logs_action_not_blank CHECK (BTRIM(action) <> ''),
  CONSTRAINT chk_audit_logs_entity_type_not_blank CHECK (BTRIM(entity_type) <> ''),
  CONSTRAINT chk_audit_logs_metadata_object CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX idx_audit_logs_user_id ON audit_logs (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at DESC);
