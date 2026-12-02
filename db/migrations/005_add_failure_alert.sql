-- When the owner was alerted on WhatsApp about a failed paid order; ensures one alert per order.
ALTER TABLE transactions ADD COLUMN failure_alert_at DATETIME NULL;

-- Orders already on the Refunds page are known to the owner; don't alert about them again.
UPDATE transactions SET failure_alert_at = NOW() WHERE refund_status IN ('due', 'refunded');
