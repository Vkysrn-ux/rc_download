-- Track whether a paid order was actually delivered, so paid-but-undelivered orders can be refunded.
ALTER TABLE transactions
  ADD COLUMN delivered_at DATETIME NULL,
  ADD COLUMN refund_status ENUM('none', 'due', 'refunded') NOT NULL DEFAULT 'none',
  ADD COLUMN refunded_at DATETIME NULL,
  ADD COLUMN refund_note VARCHAR(255) NULL,
  ADD INDEX idx_transactions_refund (refund_status, delivered_at, created_at);

-- Delivery was never recorded before this migration; treat existing completed orders as delivered.
-- Suspected past failures are reviewed separately and flagged by hand.
UPDATE transactions SET delivered_at = created_at WHERE status = 'completed' AND delivered_at IS NULL;
