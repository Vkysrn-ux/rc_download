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
