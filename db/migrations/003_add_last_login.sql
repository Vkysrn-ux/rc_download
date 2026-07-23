-- Migration: Add last_login_at to users
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at DATETIME NULL AFTER is_active;
