-- CreateTable
CREATE TABLE `ExternalRecordLink` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `provider` ENUM('ORIS', 'EVENTOR') NOT NULL,
    `entityType` ENUM('CLASS', 'COMPETITOR') NOT NULL,
    `externalId` VARCHAR(64) NOT NULL,
    `localId` VARCHAR(64) NOT NULL,
    `baseline` JSON NOT NULL,
    `lastSyncedAt` DATETIME(3) NOT NULL,
    `archivedAt` DATETIME(3) NULL,

    UNIQUE INDEX `ExternalRecordLink_external_uq`(`eventId`, `provider`, `entityType`, `externalId`),
    UNIQUE INDEX `ExternalRecordLink_local_uq`(`eventId`, `provider`, `entityType`, `localId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ExternalSyncRun` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `provider` ENUM('ORIS', 'EVENTOR') NOT NULL,
    `mode` VARCHAR(32) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `summary` JSON NOT NULL,
    `planHash` CHAR(64) NOT NULL,
    `error` VARCHAR(500) NULL,
    `requestedById` INTEGER UNSIGNED NOT NULL,
    `startedAt` DATETIME(3) NOT NULL,
    `finishedAt` DATETIME(3) NULL,

    INDEX `ExternalSyncRun_event_started_idx`(`eventId`, `startedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ExternalRecordLink` ADD CONSTRAINT `ExternalRecordLink_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExternalSyncRun` ADD CONSTRAINT `ExternalSyncRun_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

