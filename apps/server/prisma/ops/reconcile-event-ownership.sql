-- Idempotent reconciliation for the rollout window (ADR 0034, expand phase).
-- Pods of the previous release keep creating events with only Event.authorId
-- and no OWNER membership until they are replaced. Run once after the last old
-- pod has terminated (mariadb ofeed < reconcile-event-ownership.sql). Safe to
-- repeat: it only touches events that currently have no OWNER, never assigns
-- ownership to a missing or deleted account (those go to EventOwnershipReview)
-- and sets the ownerEventId guard for the roles it creates.

INSERT IGNORE INTO `EventOwnershipReview` (`eventId`, `createdById`, `reason`)
SELECT e.`id`, e.`authorId`,
  CASE
    WHEN e.`authorId` IS NULL THEN 'NO_CREATOR'
    ELSE 'CREATOR_DELETED'
  END
FROM `Event` e
LEFT JOIN `User` u ON u.`id` = e.`authorId`
WHERE NOT EXISTS (
    SELECT 1 FROM `EventMemberRole` r JOIN `EventMember` m ON m.`id` = r.`memberId`
    WHERE m.`eventId` = e.`id` AND r.`role` = 'OWNER'
  )
  AND (e.`authorId` IS NULL OR u.`id` IS NULL OR u.`deletedAt` IS NOT NULL);

INSERT INTO `EventMember` (`id`, `eventId`, `userId`, `invitedById`, `createdAt`, `updatedAt`)
SELECT CONCAT('em_', e.`id`), e.`id`, e.`authorId`, NULL, NOW(3), NOW(3)
FROM `Event` e
JOIN `User` u ON u.`id` = e.`authorId` AND u.`deletedAt` IS NULL
WHERE NOT EXISTS (
    SELECT 1 FROM `EventMemberRole` r JOIN `EventMember` m ON m.`id` = r.`memberId`
    WHERE m.`eventId` = e.`id` AND r.`role` = 'OWNER'
  )
  AND NOT EXISTS (
    SELECT 1 FROM `EventMember` m WHERE m.`eventId` = e.`id` AND m.`userId` = e.`authorId`
  );

INSERT INTO `EventMemberRole` (`id`, `memberId`, `role`)
SELECT CONCAT('emr_', m.`id`), m.`id`, 'OWNER'
FROM `Event` e
JOIN `User` u ON u.`id` = e.`authorId` AND u.`deletedAt` IS NULL
JOIN `EventMember` m ON m.`eventId` = e.`id` AND m.`userId` = e.`authorId`
WHERE NOT EXISTS (
  SELECT 1 FROM `EventMemberRole` r JOIN `EventMember` m2 ON m2.`id` = r.`memberId`
  WHERE m2.`eventId` = e.`id` AND r.`role` = 'OWNER'
);

UPDATE `EventMemberRole` r
JOIN `EventMember` m ON m.`id` = r.`memberId`
SET r.`ownerEventId` = m.`eventId`
WHERE r.`role` = 'OWNER' AND r.`ownerEventId` IS NULL;
