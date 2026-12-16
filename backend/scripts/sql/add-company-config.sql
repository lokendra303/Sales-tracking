-- Company config: visit start/finish distance and desk sidebar names.
-- Safe to run more than once. Run on the API database, then restart the API.

DROP PROCEDURE IF EXISTS add_company_config_columns;
DELIMITER $$
CREATE PROCEDURE add_company_config_columns()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenantsettings' AND COLUMN_NAME = 'visitStartRadiusMeters'
  ) THEN
    ALTER TABLE `tenantsettings` ADD COLUMN `visitStartRadiusMeters` INT NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenantsettings' AND COLUMN_NAME = 'visitFinishRadiusMeters'
  ) THEN
    ALTER TABLE `tenantsettings` ADD COLUMN `visitFinishRadiusMeters` INT NOT NULL DEFAULT 300;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenantsettings' AND COLUMN_NAME = 'navLabels'
  ) THEN
    ALTER TABLE `tenantsettings` ADD COLUMN `navLabels` JSON NULL;
  END IF;
END$$
DELIMITER ;
CALL add_company_config_columns();
DROP PROCEDURE IF EXISTS add_company_config_columns;
