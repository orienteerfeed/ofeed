-- ADR 0035: spectator reactions (aggregates + pseudonymous per-viewer records).
ALTER TABLE `Event`
    ADD COLUMN `reactionsEnabled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `reactionsNegativePolicy` ENUM('ALLOW', 'YOUTH_POSITIVE_ONLY', 'POSITIVE_ONLY') NOT NULL DEFAULT 'YOUTH_POSITIVE_ONLY',
    ADD COLUMN `reactionsRequireSignIn` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `CompetitorReaction` (
  `viewerKey` VARCHAR(80) NOT NULL,
  `competitorId` INTEGER UNSIGNED NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `reaction` ENUM('like', 'heart', 'fire', 'rocket', 'bomb', 'poop', 'seeNoEvil', 'dislike') NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`viewerKey`, `competitorId`),
  INDEX `CompetitorReaction_event_idx` (`eventId`),
  INDEX `CompetitorReaction_competitor_idx` (`competitorId`),
  CONSTRAINT `CompetitorReaction_competitorId_fkey` FOREIGN KEY (`competitorId`) REFERENCES `Competitor` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CompetitorReaction_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CompetitorReactionCount` (
  `competitorId` INTEGER UNSIGNED NOT NULL,
  `reaction` ENUM('like', 'heart', 'fire', 'rocket', 'bomb', 'poop', 'seeNoEvil', 'dislike') NOT NULL,
  `count` INTEGER UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`competitorId`, `reaction`),
  CONSTRAINT `CompetitorReactionCount_competitorId_fkey` FOREIGN KEY (`competitorId`) REFERENCES `Competitor` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
