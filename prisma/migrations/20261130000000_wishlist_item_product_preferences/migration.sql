ALTER TABLE `Item`
  ADD COLUMN `productPreferences` JSON NULL,
  ADD COLUMN `productPreferencesUpdatedAt` DATETIME(3) NULL;
