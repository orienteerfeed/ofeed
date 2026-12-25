-- ADR 0034: one ownership model. The current owner is the EventMember holding
-- the OWNER role; Event.authorId becomes the historical creator (createdById).

-- 1. Rename the historical author column (drop and re-add the FK so the
--    constraint and index names match the Prisma schema).
ALTER TABLE `Event` DROP FOREIGN KEY `Event_authorId_fkey`;
ALTER TABLE `Event` DROP INDEX `Event_authorId_fkey`;
ALTER TABLE `Event` RENAME COLUMN `authorId` TO `createdById`;
ALTER TABLE `Event` ADD CONSTRAINT `Event_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Data-generation epoch for offline reconciliation (authorityEpoch exists).
ALTER TABLE `Event` ADD COLUMN `dataEpoch` INTEGER UNSIGNED NOT NULL DEFAULT 1;

-- 3. Backfill review queue.
CREATE TABLE `EventOwnershipReview` (
    `eventId` VARCHAR(191) NOT NULL,
    `createdById` INTEGER UNSIGNED NULL,
    `reason` VARCHAR(32) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolvedAt` DATETIME(3) NULL,

    INDEX `EventOwnershipReview_resolvedAt_idx`(`resolvedAt`),
    PRIMARY KEY (`eventId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4. Owners that are deleted/anonymized accounts (granted by the earlier
--    authorship backfill) are not owners: record them and drop the role.
INSERT IGNORE INTO `EventOwnershipReview` (`eventId`, `createdById`, `reason`)
SELECT m.`eventId`, m.`userId`, 'OWNER_DELETED'
FROM `EventMemberRole` r
JOIN `EventMember` m ON m.`id` = r.`memberId`
JOIN `User` u ON u.`id` = m.`userId`
WHERE r.`role` = 'OWNER' AND u.`deletedAt` IS NOT NULL;

DELETE r FROM `EventMemberRole` r
JOIN `EventMember` m ON m.`id` = r.`memberId`
JOIN `User` u ON u.`id` = m.`userId`
WHERE r.`role` = 'OWNER' AND u.`deletedAt` IS NOT NULL;

DELETE m FROM `EventMember` m
JOIN `User` u ON u.`id` = m.`userId`
WHERE u.`deletedAt` IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM `EventMemberRole` r WHERE r.`memberId` = m.`id`);

-- 5. Creators of events without an OWNER become owners, unless the creator is
--    missing or deleted: those events are queued for review, never assigned to
--    a guessed account. Inactive (not yet verified) creators keep ownership.
INSERT IGNORE INTO `EventOwnershipReview` (`eventId`, `createdById`, `reason`)
SELECT e.`id`, e.`createdById`,
  CASE
    WHEN e.`createdById` IS NULL THEN 'NO_CREATOR'
    ELSE 'CREATOR_DELETED'
  END
FROM `Event` e
LEFT JOIN `User` u ON u.`id` = e.`createdById`
WHERE NOT EXISTS (
    SELECT 1 FROM `EventMemberRole` r JOIN `EventMember` m ON m.`id` = r.`memberId`
    WHERE m.`eventId` = e.`id` AND r.`role` = 'OWNER'
  )
  AND (e.`createdById` IS NULL OR u.`id` IS NULL OR u.`deletedAt` IS NOT NULL);

INSERT INTO `EventMember` (`id`, `eventId`, `userId`, `invitedById`, `createdAt`, `updatedAt`)
SELECT CONCAT('em_', e.`id`), e.`id`, e.`createdById`, NULL, NOW(3), NOW(3)
FROM `Event` e
JOIN `User` u ON u.`id` = e.`createdById` AND u.`deletedAt` IS NULL
WHERE NOT EXISTS (
    SELECT 1 FROM `EventMemberRole` r JOIN `EventMember` m ON m.`id` = r.`memberId`
    WHERE m.`eventId` = e.`id` AND r.`role` = 'OWNER'
  )
  AND NOT EXISTS (
    SELECT 1 FROM `EventMember` m WHERE m.`eventId` = e.`id` AND m.`userId` = e.`createdById`
  );

INSERT INTO `EventMemberRole` (`id`, `memberId`, `role`)
SELECT CONCAT('emr_', m.`id`), m.`id`, 'OWNER'
FROM `Event` e
JOIN `User` u ON u.`id` = e.`createdById` AND u.`deletedAt` IS NULL
JOIN `EventMember` m ON m.`eventId` = e.`id` AND m.`userId` = e.`createdById`
WHERE NOT EXISTS (
  SELECT 1 FROM `EventMemberRole` r JOIN `EventMember` m2 ON m2.`id` = r.`memberId`
  WHERE m2.`eventId` = e.`id` AND r.`role` = 'OWNER'
);

-- 6. A second OWNER on one event (not producible by the application) is
--    demoted to EVENT_DIRECTOR deterministically: oldest membership wins.
CREATE TEMPORARY TABLE `_owner_keep` AS
SELECT m.`eventId` AS `eventId`, MIN(r.`id`) AS `keepRoleId`
FROM `EventMemberRole` r JOIN `EventMember` m ON m.`id` = r.`memberId`
WHERE r.`role` = 'OWNER'
GROUP BY m.`eventId`;

DELETE r FROM `EventMemberRole` r
JOIN `EventMember` m ON m.`id` = r.`memberId`
JOIN `_owner_keep` k ON k.`eventId` = m.`eventId`
WHERE r.`role` = 'OWNER' AND r.`id` <> k.`keepRoleId`
  AND EXISTS (
    SELECT 1 FROM (SELECT `memberId`, `role` FROM `EventMemberRole`) d
    WHERE d.`memberId` = r.`memberId` AND d.`role` = 'EVENT_DIRECTOR'
  );

UPDATE `EventMemberRole` r
JOIN `EventMember` m ON m.`id` = r.`memberId`
JOIN `_owner_keep` k ON k.`eventId` = m.`eventId`
SET r.`role` = 'EVENT_DIRECTOR'
WHERE r.`role` = 'OWNER' AND r.`id` <> k.`keepRoleId`;

DROP TEMPORARY TABLE `_owner_keep`;

-- 7. Hard single-owner guarantee.
ALTER TABLE `EventMemberRole` ADD COLUMN `ownerEventId` VARCHAR(191) NULL;

UPDATE `EventMemberRole` r
JOIN `EventMember` m ON m.`id` = r.`memberId`
SET r.`ownerEventId` = m.`eventId`
WHERE r.`role` = 'OWNER';

CREATE UNIQUE INDEX `EventMemberRole_ownerEventId_key` ON `EventMemberRole`(`ownerEventId`);
