ALTER TABLE `user` ADD COLUMN `photoPath` VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS `profilechange` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `tenantId` INTEGER NOT NULL,
  `userId` INTEGER NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(191) NOT NULL,
  `email` VARCHAR(191) NULL,
  `designation` VARCHAR(80) NULL,
  `city` VARCHAR(80) NULL,
  `address` TEXT NULL,
  `photoPath` VARCHAR(255) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  `reviewedById` INTEGER NULL,
  `reviewedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `profilechange_tenant_status_idx`(`tenantId`, `status`),
  INDEX `profilechange_user_status_idx`(`userId`, `status`),
  PRIMARY KEY (`id`),
  CONSTRAINT `profilechange_user_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
