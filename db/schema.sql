-- MySQL schema for rc-download-app
-- Create a database and run this file, e.g.:
--   CREATE DATABASE rc_download_app CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
--   USE rc_download_app;
--   SOURCE db/schema.sql;

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(32) NULL,
  name VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user','admin') NOT NULL DEFAULT 'user',
  wallet_balance DECIMAL(10,2) NOT NULL DEFAULT 0,
  email_verified_at DATETIME NULL,
  phone_verified_at DATETIME NULL,
  referral_code VARCHAR(12) NULL,
  referred_by_user_id CHAR(36) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_users_email (email),
  UNIQUE KEY uniq_users_phone (phone),
  UNIQUE KEY uniq_referral_code (referral_code),
  KEY idx_referred_by (referred_by_user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_evt_token_hash (token_hash),
  KEY idx_evt_user_id (user_id),
  CONSTRAINT fk_evt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS email_verification_otps (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_evo_user_id (user_id),
  KEY idx_evo_expires_at (expires_at),
  CONSTRAINT fk_evo_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS otp_codes (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_otp_user_id (user_id),
  KEY idx_otp_expires_at (expires_at),
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transactions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL,
  type ENUM('recharge','download') NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  status ENUM('pending','completed','failed') NOT NULL DEFAULT 'pending',
  payment_method ENUM('wallet','upi','razorpay','cashfree','finvedex') NULL,
  description VARCHAR(255) NOT NULL,
  registration_number VARCHAR(32) NULL,
  gateway VARCHAR(32) NULL,
  gateway_order_id VARCHAR(64) NULL,
  gateway_payment_id VARCHAR(64) NULL,
  gateway_signature VARCHAR(255) NULL,
  delivered_at DATETIME NULL,
  refund_status ENUM('none','due','refunded') NOT NULL DEFAULT 'none',
  refunded_at DATETIME NULL,
  refund_note VARCHAR(255) NULL,
  failure_alert_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tx_user_created (user_id, created_at),
  KEY idx_tx_status (status),
  KEY idx_tx_gateway_order (gateway_order_id),
  KEY idx_transactions_refund (refund_status, delivered_at, created_at),
  CONSTRAINT fk_tx_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rc_documents (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL,
  registration_number VARCHAR(32) NOT NULL,
  rc_json JSON NOT NULL,
  provider VARCHAR(64) NOT NULL,
  provider_ref VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rc_reg_created (registration_number, created_at),
  KEY idx_rc_user_created (user_id, created_at),
  CONSTRAINT fk_rc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rc_api_calls (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL,
  registration_number VARCHAR(32) NOT NULL,
  provider_ref VARCHAR(255) NULL,
  base_url VARCHAR(1024) NULL,
  variant VARCHAR(32) NOT NULL DEFAULT 'unknown',
  outcome ENUM('success','failure') NOT NULL,
  http_status INT NULL,
  error_message VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rc_api_calls_variant_created (variant, created_at),
  KEY idx_rc_api_calls_user_created (user_id, created_at),
  KEY idx_rc_api_calls_reg_created (registration_number, created_at),
  CONSTRAINT fk_rc_api_calls_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Partner websites (e.g. tollmaterc.com) that buy RC lookups through our API from a prepaid balance.
CREATE TABLE IF NOT EXISTS api_partners (
  id CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  api_key_hash CHAR(64) NOT NULL,
  key_prefix VARCHAR(16) NOT NULL,
  price_per_hit DECIMAL(10,2) NOT NULL DEFAULT 0,
  balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  low_balance_alert_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_api_key_hash (api_key_hash)
) ENGINE=InnoDB;

-- One row per API request, including rejected ones, so usage can be counted and billed exactly.
CREATE TABLE IF NOT EXISTS api_partner_calls (
  id CHAR(36) NOT NULL,
  partner_id CHAR(36) NOT NULL,
  service VARCHAR(32) NOT NULL,
  query VARCHAR(32) NULL,
  outcome ENUM('success', 'not_found', 'failed', 'rejected') NOT NULL,
  source ENUM('cache', 'provider') NULL,
  charged DECIMAL(10,2) NOT NULL DEFAULT 0,
  balance_after DECIMAL(12,2) NULL,
  error VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_partner_calls (partner_id, created_at)
) ENGINE=InnoDB;

-- Balance top-ups made by an admin after the partner pays.
CREATE TABLE IF NOT EXISTS api_partner_topups (
  id CHAR(36) NOT NULL,
  partner_id CHAR(36) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  note VARCHAR(255) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_partner_topups (partner_id, created_at)
) ENGINE=InnoDB;

-- Vehicle insurance quote requests from the Insurance Status Check card.
-- The purchase cashback is credited once: bonus_credited_at is claimed atomically when admin marks the lead "sold".
CREATE TABLE IF NOT EXISTS insurance_leads (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL,
  registration_number VARCHAR(32) NOT NULL,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  vehicle VARCHAR(255) NULL,
  current_insurer VARCHAR(255) NULL,
  policy_expiry VARCHAR(32) NULL,
  status ENUM('new','contacted','sold','lost') NOT NULL DEFAULT 'new',
  note VARCHAR(500) NULL,
  bonus_amount DECIMAL(10,2) NULL,
  bonus_credited_at DATETIME NULL,
  bonus_transaction_id CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_insurance_leads_status (status, created_at),
  KEY idx_insurance_leads_user (user_id, registration_number)
) ENGINE=InnoDB;
