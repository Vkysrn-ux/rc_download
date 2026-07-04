-- Migration: Add referral program support
-- Run once on existing DB:
--   USE rc_download_app;
--   SOURCE db/migrations/002_add_referral.sql;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS referral_code VARCHAR(12) NULL,
  ADD COLUMN IF NOT EXISTS referred_by_user_id CHAR(36) NULL;

-- Generate referral codes for existing users
UPDATE users SET referral_code = CONCAT('RC', UPPER(SUBSTRING(MD5(id), 1, 6))) WHERE referral_code IS NULL;

-- Now enforce uniqueness
ALTER TABLE users
  ADD UNIQUE KEY IF NOT EXISTS uniq_referral_code (referral_code),
  ADD KEY IF NOT EXISTS idx_referred_by (referred_by_user_id),
  ADD CONSTRAINT IF NOT EXISTS fk_referred_by
    FOREIGN KEY (referred_by_user_id) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS referral_rewards (
  id CHAR(36) NOT NULL,
  referrer_user_id CHAR(36) NOT NULL,
  referred_user_id CHAR(36) NOT NULL,
  referrer_amount DECIMAL(10,2) NOT NULL DEFAULT 30.00,
  referred_amount DECIMAL(10,2) NOT NULL DEFAULT 30.00,
  status ENUM('pending','completed','failed') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_referred_user (referred_user_id),
  KEY idx_referrer_user (referrer_user_id),
  CONSTRAINT fk_rr_referrer FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_rr_referred FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
