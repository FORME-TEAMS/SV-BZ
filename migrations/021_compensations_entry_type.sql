ALTER TABLE compensations ADD COLUMN entry_type VARCHAR(32) NOT NULL DEFAULT 'compensation' AFTER amount;
