-- Append-only ledger of payments and refunds against reservations.
-- Both payments and refunds store positive amounts; transaction_type defines direction.
--
-- Service-layer rules (cross-table / aggregate, enforced in service transactions):
--   * Verify total refunds do not exceed total payments for the reservation.
--   * Verify payments do not exceed the calculated balance due (or handle overpayment).
--   * Verify recorded_by is an active user with permission (manager/receptionist).
--   * Treat rows as immutable; correct mistakes with compensating refund/payment entries.

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL,
  recorded_by UUID NOT NULL,
  amount NUMERIC(10, 2) NOT NULL,
  payment_method VARCHAR(20) NOT NULL,
  transaction_type VARCHAR(20) NOT NULL DEFAULT 'payment',
  transaction_reference VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT fk_payments_reservation
    FOREIGN KEY (reservation_id) REFERENCES reservations (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payments_recorded_by
    FOREIGN KEY (recorded_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT chk_payments_amount_positive CHECK (amount > 0),
  CONSTRAINT chk_payments_method
    CHECK (payment_method IN ('cash', 'upi', 'card', 'bank_transfer')),
  CONSTRAINT chk_payments_transaction_type
    CHECK (transaction_type IN ('payment', 'refund')),
  CONSTRAINT chk_payments_reference_not_blank
    CHECK (transaction_reference IS NULL OR BTRIM(transaction_reference) <> '')
);

-- Prevents accidental duplicate recording of the same external reference and type,
-- while still allowing a refund to share the original payment's gateway reference.
CREATE UNIQUE INDEX uq_payments_method_type_reference
  ON payments (payment_method, transaction_type, transaction_reference)
  WHERE transaction_reference IS NOT NULL;

CREATE INDEX idx_payments_reservation_id ON payments (reservation_id);
CREATE INDEX idx_payments_recorded_by ON payments (recorded_by);
CREATE INDEX idx_payments_created_at ON payments (created_at);
