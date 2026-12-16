-- AlterTable
ALTER TABLE `Event` ADD COLUMN `authorityEpoch` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    ADD COLUMN `competitionLevel` VARCHAR(32) NULL,
    ADD COLUMN `managementMode` ENUM('EXTERNAL_TIMING', 'SIMPLE', 'FULL') NOT NULL DEFAULT 'EXTERNAL_TIMING',
    ADD COLUMN `organizerOrganizationId` VARCHAR(191) NULL,
    ADD COLUMN `rulesetId` VARCHAR(32) NULL,
    ADD COLUMN `rulesetVersion` VARCHAR(16) NULL,
    ADD COLUMN `timingPrecision` ENUM('SECONDS', 'TENTHS', 'HUNDREDTHS') NOT NULL DEFAULT 'SECONDS';

-- AlterTable
ALTER TABLE `EntryPayment` ADD COLUMN `cashdeskClientId` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `OrganizerOrganization` (
    `id` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(64) NOT NULL,
    `kind` ENUM('SPORTS_CLUB', 'ORIENTEERING_CLUB', 'FEDERATION', 'TIMING_COMPANY', 'EVENT_ORGANIZER', 'INFORMAL_GROUP') NOT NULL,
    `displayName` VARCHAR(191) NOT NULL,
    `legalName` VARCHAR(255) NULL,
    `companyId` VARCHAR(32) NULL,
    `taxId` VARCHAR(32) NULL,
    `legalForm` VARCHAR(128) NULL,
    `registeredAddress` JSON NULL,
    `billingAddress` JSON NULL,
    `countryCode` CHAR(2) NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(32) NULL,
    `website` VARCHAR(255) NULL,
    `logoKey` VARCHAR(512) NULL,
    `defaultLanguage` VARCHAR(8) NOT NULL DEFAULT 'cs',
    `defaultCurrency` CHAR(3) NOT NULL DEFAULT 'CZK',
    `registrySource` VARCHAR(32) NULL,
    `registryVerifiedAt` DATETIME(3) NULL,
    `registrySnapshot` JSON NULL,
    `createdById` INTEGER UNSIGNED NOT NULL,
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `OrganizerOrganization_slug_key`(`slug`),
    INDEX `OrganizerOrganization_companyId_idx`(`companyId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrganizerMember` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `OrganizerMember_userId_idx`(`userId`),
    UNIQUE INDEX `OrganizerMember_organizationId_userId_key`(`organizationId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrganizerMemberRole` (
    `id` VARCHAR(191) NOT NULL,
    `memberId` VARCHAR(191) NOT NULL,
    `role` ENUM('OWNER', 'ADMINISTRATOR', 'EVENT_MANAGER', 'FINANCE_MANAGER', 'MEMBER') NOT NULL,

    UNIQUE INDEX `OrganizerMemberRole_memberId_role_key`(`memberId`, `role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrganizerInvitation` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `roles` JSON NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REVOKED') NOT NULL DEFAULT 'PENDING',
    `expiresAt` DATETIME(3) NOT NULL,
    `invitedById` INTEGER UNSIGNED NOT NULL,
    `acceptedById` INTEGER UNSIGNED NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `OrganizerInvitation_tokenHash_key`(`tokenHash`),
    INDEX `OrganizerInvitation_organizationId_status_idx`(`organizationId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrganizerBankAccount` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `label` VARCHAR(191) NOT NULL,
    `iban` VARCHAR(34) NOT NULL,
    `bic` VARCHAR(11) NULL,
    `accountName` VARCHAR(191) NULL,
    `currency` CHAR(3) NOT NULL,
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `OrganizerBankAccount_organizationId_idx`(`organizationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrganizerIntegration` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(32) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `configuration` JSON NULL,
    `credentialRef` VARCHAR(255) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'UNTESTED',
    `lastCheckedAt` DATETIME(3) NULL,
    `lastError` VARCHAR(512) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `OrganizerIntegration_organizationId_provider_key`(`organizationId`, `provider`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EventMember` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `invitedById` INTEGER UNSIGNED NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EventMember_userId_idx`(`userId`),
    UNIQUE INDEX `EventMember_eventId_userId_key`(`eventId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EventMemberRole` (
    `id` VARCHAR(191) NOT NULL,
    `memberId` VARCHAR(191) NOT NULL,
    `role` ENUM('OWNER', 'EVENT_DIRECTOR', 'REFEREE', 'TIMING', 'STARTER', 'FINISH_OPERATOR', 'EVENT_OFFICE', 'CASHDESK_OPERATOR', 'COURSE_SETTER', 'COMMENTATOR', 'VIEWER') NOT NULL,

    INDEX `EventMemberRole_role_idx`(`role`),
    UNIQUE INDEX `EventMemberRole_memberId_role_key`(`memberId`, `role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EventInvitation` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `roles` JSON NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REVOKED') NOT NULL DEFAULT 'PENDING',
    `expiresAt` DATETIME(3) NOT NULL,
    `invitedById` INTEGER UNSIGNED NOT NULL,
    `acceptedById` INTEGER UNSIGNED NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `EventInvitation_tokenHash_key`(`tokenHash`),
    INDEX `EventInvitation_eventId_status_idx`(`eventId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AuditLog` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actorId` INTEGER UNSIGNED NULL,
    `organizationId` VARCHAR(191) NULL,
    `eventId` VARCHAR(191) NULL,
    `action` VARCHAR(64) NOT NULL,
    `targetType` VARCHAR(32) NOT NULL,
    `targetId` VARCHAR(64) NOT NULL,
    `details` JSON NULL,
    `correlationId` CHAR(36) NULL,

    INDEX `AuditLog_organizationId_occurredAt_idx`(`organizationId`, `occurredAt`),
    INDEX `AuditLog_eventId_occurredAt_idx`(`eventId`, `occurredAt`),
    INDEX `AuditLog_actorId_occurredAt_idx`(`actorId`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OperationCommand` (
    `serverSequence` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `commandId` CHAR(36) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(128) NOT NULL,
    `deviceSequence` INTEGER UNSIGNED NOT NULL,
    `commandType` VARCHAR(64) NOT NULL,
    `schemaVersion` SMALLINT UNSIGNED NOT NULL,
    `aggregateType` VARCHAR(32) NOT NULL,
    `aggregateId` VARCHAR(128) NOT NULL,
    `actorId` INTEGER UNSIGNED NOT NULL,
    `authorizationGrantId` VARCHAR(64) NULL,
    `correlationId` CHAR(36) NOT NULL,
    `envelopeHash` CHAR(64) NOT NULL,
    `envelope` JSON NOT NULL,
    `status` ENUM('APPLIED', 'CONFLICT', 'REJECTED') NOT NULL,
    `outcome` JSON NOT NULL,
    `clientCreatedAt` DATETIME(3) NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `OperationCommand_commandId_key`(`commandId`),
    INDEX `OperationCommand_eventId_serverSequence_idx`(`eventId`, `serverSequence`),
    INDEX `OperationCommand_eventId_aggregateType_aggregateId_idx`(`eventId`, `aggregateType`, `aggregateId`),
    UNIQUE INDEX `OperationCommand_device_sequence_uq`(`eventId`, `deviceId`, `deviceSequence`),
    PRIMARY KEY (`serverSequence`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OperationAggregate` (
    `eventId` VARCHAR(191) NOT NULL,
    `aggregateType` VARCHAR(32) NOT NULL,
    `aggregateId` VARCHAR(128) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`eventId`, `aggregateType`, `aggregateId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OfflineGrant` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `deviceId` VARCHAR(128) NOT NULL,
    `permissions` JSON NOT NULL,
    `issuedAt` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `authorityEpoch` INTEGER UNSIGNED NOT NULL,
    `revokedAt` DATETIME(3) NULL,

    INDEX `OfflineGrant_eventId_userId_deviceId_idx`(`eventId`, `userId`, `deviceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StartListRevision` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `revision` INTEGER UNSIGNED NOT NULL,
    `status` ENUM('DRAFT', 'VALIDATED', 'PUBLISHED', 'LOCKED', 'SUPERSEDED') NOT NULL DEFAULT 'DRAFT',
    `rulesetId` VARCHAR(32) NOT NULL,
    `rulesetVersion` VARCHAR(16) NOT NULL,
    `competitionLevel` VARCHAR(32) NULL,
    `seed` VARCHAR(64) NOT NULL,
    `generation` JSON NOT NULL,
    `inputHash` VARCHAR(64) NOT NULL,
    `assignments` JSON NOT NULL,
    `vacancies` JSON NOT NULL,
    `validation` JSON NOT NULL,
    `compliant` BOOLEAN NOT NULL,
    `generatedById` INTEGER UNSIGNED NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `publishedAt` DATETIME(3) NULL,
    `publishedById` INTEGER UNSIGNED NULL,
    `lockedAt` DATETIME(3) NULL,
    `lockedById` INTEGER UNSIGNED NULL,
    `supersededAt` DATETIME(3) NULL,

    INDEX `StartListRevision_eventId_status_idx`(`eventId`, `status`),
    UNIQUE INDEX `StartListRevision_eventId_revision_key`(`eventId`, `revision`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CardReadout` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `commandId` CHAR(36) NOT NULL,
    `transponderId` VARCHAR(96) NOT NULL,
    `deviceId` VARCHAR(128) NOT NULL,
    `readAt` DATETIME(3) NOT NULL,
    `evidence` JSON NOT NULL,
    `contentHash` VARCHAR(64) NOT NULL,
    `competitorId` INTEGER UNSIGNED NULL,
    `status` ENUM('ASSIGNED', 'UNKNOWN_CARD', 'AMBIGUOUS', 'DUPLICATE') NOT NULL,
    `assignedById` INTEGER UNSIGNED NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `CardReadout_commandId_key`(`commandId`),
    INDEX `CardReadout_eventId_transponderId_idx`(`eventId`, `transponderId`),
    INDEX `CardReadout_eventId_status_idx`(`eventId`, `status`),
    INDEX `CardReadout_eventId_competitorId_idx`(`eventId`, `competitorId`),
    INDEX `CardReadout_eventId_contentHash_idx`(`eventId`, `contentHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ResultDecision` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `commandId` CHAR(36) NOT NULL,
    `competitorId` INTEGER UNSIGNED NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `payload` JSON NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `decidedById` INTEGER UNSIGNED NOT NULL,
    `decidedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ResultDecision_commandId_key`(`commandId`),
    INDEX `ResultDecision_eventId_competitorId_idx`(`eventId`, `competitorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CashdeskSession` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `deviceId` VARCHAR(128) NOT NULL,
    `operatorId` INTEGER UNSIGNED NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `openingMinor` INTEGER NOT NULL,
    `closingMinor` INTEGER NULL,
    `expectedMinor` INTEGER NULL,
    `openedAt` DATETIME(3) NOT NULL,
    `closedAt` DATETIME(3) NULL,
    `closingNote` VARCHAR(500) NULL,

    INDEX `CashdeskSession_eventId_deviceId_idx`(`eventId`, `deviceId`),
    UNIQUE INDEX `CashdeskSession_eventId_clientId_key`(`eventId`, `clientId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Event_organizerOrganizationId_idx` ON `Event`(`organizerOrganizationId`);

-- CreateIndex
CREATE INDEX `EntryPayment_event_cashdesk_idx` ON `EntryPayment`(`eventId`, `cashdeskClientId`);

-- AddForeignKey
ALTER TABLE `Event` ADD CONSTRAINT `Event_organizerOrganizationId_fkey` FOREIGN KEY (`organizerOrganizationId`) REFERENCES `OrganizerOrganization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerMember` ADD CONSTRAINT `OrganizerMember_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `OrganizerOrganization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerMember` ADD CONSTRAINT `OrganizerMember_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerMemberRole` ADD CONSTRAINT `OrganizerMemberRole_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `OrganizerMember`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerInvitation` ADD CONSTRAINT `OrganizerInvitation_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `OrganizerOrganization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerBankAccount` ADD CONSTRAINT `OrganizerBankAccount_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `OrganizerOrganization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerIntegration` ADD CONSTRAINT `OrganizerIntegration_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `OrganizerOrganization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EventMember` ADD CONSTRAINT `EventMember_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EventMember` ADD CONSTRAINT `EventMember_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EventMemberRole` ADD CONSTRAINT `EventMemberRole_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `EventMember`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EventInvitation` ADD CONSTRAINT `EventInvitation_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OperationCommand` ADD CONSTRAINT `OperationCommand_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OfflineGrant` ADD CONSTRAINT `OfflineGrant_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StartListRevision` ADD CONSTRAINT `StartListRevision_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CardReadout` ADD CONSTRAINT `CardReadout_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ResultDecision` ADD CONSTRAINT `ResultDecision_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CashdeskSession` ADD CONSTRAINT `CashdeskSession_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: every existing event author becomes the explicit event owner.
-- Deterministic ids keep the backfill idempotent if re-run manually.
INSERT INTO `EventMember` (`id`, `eventId`, `userId`, `invitedById`, `createdAt`, `updatedAt`)
SELECT CONCAT('em_', e.`id`), e.`id`, e.`authorId`, NULL, NOW(3), NOW(3)
FROM `Event` e
WHERE e.`authorId` IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM `EventMember` m WHERE m.`eventId` = e.`id` AND m.`userId` = e.`authorId`
  );

INSERT INTO `EventMemberRole` (`id`, `memberId`, `role`)
SELECT CONCAT('emr_', m.`id`), m.`id`, 'OWNER'
FROM `EventMember` m
JOIN `Event` e ON e.`id` = m.`eventId` AND e.`authorId` = m.`userId`
WHERE NOT EXISTS (
  SELECT 1 FROM `EventMemberRole` r WHERE r.`memberId` = m.`id` AND r.`role` = 'OWNER'
);
