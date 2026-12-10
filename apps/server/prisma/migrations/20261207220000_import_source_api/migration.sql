-- AlterTable
ALTER TABLE `EventImportState` MODIFY `sourceType` ENUM('IOF_XML', 'MEOS', 'API') NOT NULL;
