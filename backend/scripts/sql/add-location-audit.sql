-- Location history for the Live map History tab.
-- Safe to run more than once. Run on the production database, then restart the API.

CREATE TABLE IF NOT EXISTS `locationaudit` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `tenantId` INT NOT NULL,
  `userId` INT NOT NULL,
  `sessionId` INT NULL,
  `visitId` INT NULL,
  `event` VARCHAR(32) NOT NULL,
  `note` VARCHAR(200) NULL,
  `lat` DECIMAL(10, 7) NOT NULL,
  `lng` DECIMAL(10, 7) NOT NULL,
  `accuracy` DECIMAL(8, 2) NULL,
  `capturedAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `locationaudit_tenant_user_time` (`tenantId`, `userId`, `capturedAt`),
  CONSTRAINT `locationaudit_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `locationaudit_user_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
