ALTER TABLE `CreatorPage`
    ADD COLUMN `contentRevision` VARCHAR(36) NULL;

ALTER TABLE `CreatorProfile`
    ADD COLUMN `publishedContentRevision` VARCHAR(36) NULL;

UPDATE `CreatorPage`
SET `contentRevision` = UUID()
WHERE `content` IS NOT NULL;

UPDATE `CreatorProfile` AS profile
JOIN `CreatorPage` AS page ON page.`profileId` = profile.`id`
SET profile.`publishedContentRevision` = page.`contentRevision`
WHERE CAST(profile.`publishedContent` AS CHAR) = CAST(page.`content` AS CHAR);
