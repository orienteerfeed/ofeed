-- AlterTable
ALTER TABLE `OrganizerOrganization`
    ADD COLUMN `clubRegistry` VARCHAR(32) NULL,
    ADD COLUMN `clubAbbr` VARCHAR(3) NULL,
    ADD COLUMN `clubVerifiedAt` DATETIME(3) NULL,
    ADD COLUMN `clubVerifiedById` INTEGER UNSIGNED NULL;

-- CreateIndex
CREATE UNIQUE INDEX `OrganizerOrganization_clubRegistry_clubAbbr_key` ON `OrganizerOrganization`(`clubRegistry`, `clubAbbr`);
