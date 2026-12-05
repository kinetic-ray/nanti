ALTER TABLE `CreatorProfile`
  ADD COLUMN `publishedName` VARCHAR(100) NULL,
  ADD COLUMN `publicationVersion` VARCHAR(36) NULL;

ALTER TABLE `CreatorProduct`
  ADD COLUMN `publishedData` JSON NULL,
  ADD COLUMN `publishedPhoto` MEDIUMBLOB NULL;

ALTER TABLE `CreatorCollection`
  ADD COLUMN `publishedData` JSON NULL;

-- Freeze the catalog already visible to visitors at cutover. Existing
-- published appearance and page content retain their independent snapshots.
START TRANSACTION;

UPDATE CreatorProfile
SET publishedName = name, publicationVersion = UUID()
WHERE publishedDesign IS NOT NULL;

UPDATE CreatorProduct p
JOIN CreatorProfile s ON s.id = p.profileId
SET p.publishedPhoto = p.photo,
    p.publishedData = JSON_OBJECT(
      'id', p.id, 'title', p.title, 'url', p.url, 'description', p.description,
      'category', p.category, 'priceMinor', p.priceMinor, 'currency', p.currency,
      'hasPhoto', p.hasPhoto, 'color', p.color, 'productType', p.productType,
      'featured', p.featured, 'editRevision', p.editRevision
    )
WHERE p.published = 1 AND s.publishedDesign IS NOT NULL;

UPDATE CreatorCollection c
JOIN CreatorProfile s ON s.id = c.profileId
SET c.publishedData = JSON_OBJECT(
  'id', c.id, 'name', c.name, 'description', c.description,
  'coverProductId', c.coverProductId, 'revision', c.revision,
  'members', JSON_EXTRACT(COALESCE((
    SELECT JSON_OBJECTAGG(cp.productId, cp.position)
    FROM CreatorCollectionProduct cp
    JOIN CreatorProduct p ON p.id = cp.productId
    WHERE cp.collectionId = c.id AND p.profileId = c.profileId AND p.published = 1
  ), '{}'), '$')
)
WHERE c.published = 1 AND s.publishedDesign IS NOT NULL;

COMMIT;
