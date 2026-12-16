-- ADR 0031: code of a replacement timing unit at a control.
-- AlterTable
ALTER TABLE `Control` ADD COLUMN `alternativeCode` VARCHAR(32) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Control_event_alternative_code_uq` ON `Control`(`eventId`, `alternativeCode`);

