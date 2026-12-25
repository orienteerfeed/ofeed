-- ADR 0030: optional upload of start lists and results to a live results service.
-- CreateTable
CREATE TABLE `EventIntegration` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `provider` ENUM('ORESULTS') NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `apiKeyEncrypted` VARCHAR(1024) NOT NULL,
    `apiKeyHint` VARCHAR(4) NULL,
    `revision` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `startListHash` CHAR(64) NULL,
    `startListUploadedAt` DATETIME(3) NULL,
    `resultsHash` CHAR(64) NULL,
    `resultsUploadedAt` DATETIME(3) NULL,
    `lastCheckedAt` DATETIME(3) NULL,
    `failures` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `lastErrorCode` VARCHAR(32) NULL,
    `lastErrorDetail` VARCHAR(255) NULL,
    `nextRunAt` DATETIME(3) NULL,
    `claimedUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EventIntegration_due_idx`(`enabled`, `nextRunAt`),
    UNIQUE INDEX `EventIntegration_event_provider_uq`(`eventId`, `provider`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `EventIntegration` ADD CONSTRAINT `EventIntegration_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

