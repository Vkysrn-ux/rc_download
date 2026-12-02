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
