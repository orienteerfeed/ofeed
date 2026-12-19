-- ADR 0035/0036/0037: delegated connectors (MCP), operation proposals, usage accounting. Additive only.
-- CreateTable
CREATE TABLE `ConnectorClient` (
    `id` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(512) NOT NULL,
    `registrationType` ENUM('CIMD', 'DCR', 'PRE') NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `clientUri` VARCHAR(512) NULL,
    `logoUri` VARCHAR(512) NULL,
    `redirectUris` JSON NOT NULL,
    `softwareId` VARCHAR(191) NULL,
    `metadataFetchedAt` DATETIME(3) NULL,
    `disabledAt` DATETIME(3) NULL,
    `disabledReason` VARCHAR(255) NULL,
    `limitOverrides` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `lastUsedAt` DATETIME(3) NULL,

    UNIQUE INDEX `ConnectorClient_clientId_key`(`clientId`),
    INDEX `ConnectorClient_type_created_idx`(`registrationType`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ConnectorAuthRequest` (
    `id` CHAR(36) NOT NULL,
    `clientRowId` VARCHAR(191) NOT NULL,
    `redirectUri` VARCHAR(1024) NOT NULL,
    `scopes` VARCHAR(1024) NOT NULL,
    `state` VARCHAR(512) NULL,
    `codeChallenge` VARCHAR(128) NOT NULL,
    `resource` VARCHAR(512) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `consumedAt` DATETIME(3) NULL,

    INDEX `ConnectorAuthRequest_expires_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ConnectorGrant` (
    `id` VARCHAR(191) NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `clientRowId` VARCHAR(191) NOT NULL,
    `scopes` VARCHAR(1024) NOT NULL,
    `resource` VARCHAR(512) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `lastUsedAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `revokedBy` VARCHAR(16) NULL,
    `revocationReason` VARCHAR(64) NULL,

    INDEX `ConnectorGrant_user_active_idx`(`userId`, `revokedAt`),
    INDEX `ConnectorGrant_client_active_idx`(`clientRowId`, `revokedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ConnectorAuthCode` (
    `id` VARCHAR(191) NOT NULL,
    `codeHash` CHAR(64) NOT NULL,
    `grantId` VARCHAR(191) NOT NULL,
    `redirectUri` VARCHAR(1024) NOT NULL,
    `codeChallenge` VARCHAR(128) NOT NULL,
    `scopes` VARCHAR(1024) NOT NULL,
    `resource` VARCHAR(512) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `consumedAt` DATETIME(3) NULL,

    UNIQUE INDEX `ConnectorAuthCode_codeHash_key`(`codeHash`),
    INDEX `ConnectorAuthCode_expires_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ConnectorRefreshToken` (
    `id` VARCHAR(191) NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `grantId` VARCHAR(191) NOT NULL,
    `familyId` CHAR(36) NOT NULL,
    `generation` INTEGER UNSIGNED NOT NULL,
    `scopes` VARCHAR(1024) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `consumedAt` DATETIME(3) NULL,
    `replacementId` VARCHAR(191) NULL,

    UNIQUE INDEX `ConnectorRefreshToken_tokenHash_key`(`tokenHash`),
    INDEX `ConnectorRefreshToken_grant_idx`(`grantId`),
    INDEX `ConnectorRefreshToken_expires_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpSettings` (
    `id` TINYINT UNSIGNED NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `readOnly` BOOLEAN NOT NULL DEFAULT false,
    `writesEnabled` BOOLEAN NOT NULL DEFAULT true,
    `registrationEnabled` BOOLEAN NOT NULL DEFAULT true,
    `organizerWritesEnabled` BOOLEAN NOT NULL DEFAULT true,
    `analyticsEnabled` BOOLEAN NOT NULL DEFAULT true,
    `limits` JSON NULL,
    `retention` JSON NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `updatedById` INTEGER UNSIGNED NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpToolPolicy` (
    `toolName` VARCHAR(64) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `weight` SMALLINT UNSIGNED NULL,
    `perMinuteLimit` SMALLINT UNSIGNED NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `updatedById` INTEGER UNSIGNED NULL,

    PRIMARY KEY (`toolName`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpUserPolicy` (
    `userId` INTEGER UNSIGNED NOT NULL,
    `suspendedAt` DATETIME(3) NULL,
    `suspendReason` VARCHAR(64) NULL,
    `limitOverrides` JSON NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `updatedById` INTEGER UNSIGNED NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EntryDraft` (
    `id` CHAR(36) NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `grantId` VARCHAR(191) NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `contact` JSON NOT NULL,
    `items` JSON NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `EntryDraft_user_expires_idx`(`userId`, `expiresAt`),
    INDEX `EntryDraft_expires_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpOperationProposal` (
    `id` CHAR(36) NOT NULL,
    `kind` ENUM('ENTRY_ORDER_SUBMIT', 'ENTRY_ORDER_CANCEL', 'EVENT_UPDATE') NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `clientRowId` VARCHAR(191) NULL,
    `grantId` VARCHAR(191) NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `targetType` VARCHAR(32) NOT NULL,
    `targetId` VARCHAR(64) NOT NULL,
    `payload` JSON NOT NULL,
    `payloadHash` CHAR(64) NOT NULL,
    `resourceVersion` VARCHAR(64) NULL,
    `priceSnapshot` JSON NULL,
    `status` ENUM('PENDING', 'APPROVED', 'EXECUTED', 'REJECTED', 'EXPIRED', 'INVALIDATED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `idempotencyKey` VARCHAR(128) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `decidedAt` DATETIME(3) NULL,
    `executedAt` DATETIME(3) NULL,
    `resultRef` VARCHAR(64) NULL,
    `errorCode` VARCHAR(64) NULL,

    INDEX `McpOperationProposal_status_expires_idx`(`status`, `expiresAt`),
    UNIQUE INDEX `McpOperationProposal_user_idem_uq`(`userId`, `idempotencyKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpUsageRecord` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `userId` INTEGER UNSIGNED NULL,
    `clientRowId` VARCHAR(191) NULL,
    `grantId` VARCHAR(191) NULL,
    `kind` ENUM('PROTOCOL', 'TOOL') NOT NULL,
    `method` VARCHAR(64) NOT NULL,
    `toolName` VARCHAR(64) NULL,
    `outcome` VARCHAR(32) NOT NULL,
    `errorCategory` VARCHAR(32) NULL,
    `durationMs` INTEGER UNSIGNED NOT NULL,
    `requestBytes` INTEGER UNSIGNED NOT NULL,
    `responseBytes` INTEGER UNSIGNED NOT NULL,
    `estInputTokens` INTEGER UNSIGNED NOT NULL,
    `estOutputTokens` INTEGER UNSIGNED NOT NULL,
    `units` SMALLINT UNSIGNED NOT NULL,
    `correlationId` VARCHAR(64) NULL,

    INDEX `McpUsageRecord_occurred_idx`(`occurredAt`),
    INDEX `McpUsageRecord_user_idx`(`userId`, `occurredAt`),
    INDEX `McpUsageRecord_client_idx`(`clientRowId`, `occurredAt`),
    INDEX `McpUsageRecord_tool_idx`(`toolName`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpUsageDaily` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `day` DATE NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `clientRowId` VARCHAR(30) NOT NULL,
    `grantId` VARCHAR(30) NOT NULL,
    `toolName` VARCHAR(64) NOT NULL,
    `outcome` VARCHAR(32) NOT NULL,
    `calls` INTEGER UNSIGNED NOT NULL,
    `units` INTEGER UNSIGNED NOT NULL,
    `requestBytes` BIGINT UNSIGNED NOT NULL,
    `responseBytes` BIGINT UNSIGNED NOT NULL,
    `estInputTokens` BIGINT UNSIGNED NOT NULL,
    `estOutputTokens` BIGINT UNSIGNED NOT NULL,
    `durationMsSum` BIGINT UNSIGNED NOT NULL,
    `durationMsMax` INTEGER UNSIGNED NOT NULL,

    INDEX `McpUsageDaily_user_idx`(`userId`, `day`),
    UNIQUE INDEX `McpUsageDaily_key_uq`(`day`, `userId`, `clientRowId`, `grantId`, `toolName`, `outcome`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `McpUsageMonthly` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `month` DATE NOT NULL,
    `userId` INTEGER UNSIGNED NOT NULL,
    `clientRowId` VARCHAR(30) NOT NULL,
    `toolName` VARCHAR(64) NOT NULL,
    `outcome` VARCHAR(32) NOT NULL,
    `calls` INTEGER UNSIGNED NOT NULL,
    `units` INTEGER UNSIGNED NOT NULL,
    `estInputTokens` BIGINT UNSIGNED NOT NULL,
    `estOutputTokens` BIGINT UNSIGNED NOT NULL,

    INDEX `McpUsageMonthly_user_idx`(`userId`, `month`),
    UNIQUE INDEX `McpUsageMonthly_key_uq`(`month`, `userId`, `clientRowId`, `toolName`, `outcome`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ConnectorAuthRequest` ADD CONSTRAINT `ConnectorAuthRequest_clientRowId_fkey` FOREIGN KEY (`clientRowId`) REFERENCES `ConnectorClient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ConnectorGrant` ADD CONSTRAINT `ConnectorGrant_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ConnectorGrant` ADD CONSTRAINT `ConnectorGrant_clientRowId_fkey` FOREIGN KEY (`clientRowId`) REFERENCES `ConnectorClient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ConnectorAuthCode` ADD CONSTRAINT `ConnectorAuthCode_grantId_fkey` FOREIGN KEY (`grantId`) REFERENCES `ConnectorGrant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ConnectorRefreshToken` ADD CONSTRAINT `ConnectorRefreshToken_grantId_fkey` FOREIGN KEY (`grantId`) REFERENCES `ConnectorGrant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `McpUserPolicy` ADD CONSTRAINT `McpUserPolicy_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EntryDraft` ADD CONSTRAINT `EntryDraft_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EntryDraft` ADD CONSTRAINT `EntryDraft_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `McpOperationProposal` ADD CONSTRAINT `McpOperationProposal_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

