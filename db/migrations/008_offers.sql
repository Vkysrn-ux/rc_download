-- Recharge offer codes (Admin → Offers), their per-account use, and WhatsApp OTPs for moving failed guest
-- orders into a registered wallet. The app also creates these on first use (lib/server/offers.ts).
CREATE TABLE IF NOT EXISTS offers (
  id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  bonus_percent DECIMAL(5,2) NOT NULL,
  max_bonus DECIMAL(10,2) NOT NULL,
  min_recharge DECIMAL(10,2) NOT NULL,
  recharge_number INT NULL,
  new_customers_since DATETIME NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  max_redemptions INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_offers_code (code)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS offer_redemptions (
  id CHAR(36) NOT NULL,
  offer_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  transaction_id CHAR(36) NOT NULL,
  recharge_amount DECIMAL(10,2) NOT NULL,
  bonus_amount DECIMAL(10,2) NOT NULL,
  status ENUM('reserved','credited','cancelled') NOT NULL DEFAULT 'reserved',
  bonus_transaction_id CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  credited_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_offer_redemptions_txn (transaction_id),
  KEY idx_offer_redemptions_user (offer_id, user_id, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wallet_claim_otps (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wallet_claim_otps_user (user_id, created_at)
) ENGINE=InnoDB;
