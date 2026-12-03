ALTER TABLE `CreatorProfile`
    ADD COLUMN `publishedContent` JSON NULL;

ALTER TABLE `CreatorPage`
    ADD COLUMN `content` JSON NULL;
