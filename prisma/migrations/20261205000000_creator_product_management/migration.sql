ALTER TABLE `CreatorProduct`
  ADD COLUMN `featured` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `editRevision` INTEGER NOT NULL DEFAULT 0;

CREATE TABLE `CreatorCollection` (
  `id` CHAR(36) NOT NULL,
  `profileId` CHAR(36) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` VARCHAR(500) NOT NULL,
  `published` BOOLEAN NOT NULL DEFAULT false,
  `revision` INTEGER NOT NULL DEFAULT 0,
  `coverProductId` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `CreatorCollection_profileId_createdAt_idx` (`profileId`, `createdAt`),
  INDEX `CreatorCollection_coverProductId_idx` (`coverProductId`),
  CONSTRAINT `CreatorCollection_profileId_fkey` FOREIGN KEY (`profileId`) REFERENCES `CreatorProfile` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CreatorCollection_coverProductId_fkey` FOREIGN KEY (`coverProductId`) REFERENCES `CreatorProduct` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CreatorCollectionProduct` (
  `collectionId` CHAR(36) NOT NULL,
  `productId` CHAR(36) NOT NULL,
  `position` INTEGER NOT NULL,
  PRIMARY KEY (`collectionId`, `productId`),
  INDEX `CreatorCollectionProduct_collectionId_position_idx` (`collectionId`, `position`),
  INDEX `CreatorCollectionProduct_productId_idx` (`productId`),
  CONSTRAINT `CreatorCollectionProduct_collectionId_fkey` FOREIGN KEY (`collectionId`) REFERENCES `CreatorCollection` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CreatorCollectionProduct_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `CreatorProduct` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
