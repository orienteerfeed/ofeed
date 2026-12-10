-- AlterTable
ALTER TABLE `Event` ADD COLUMN `courseDefinitionRevision` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `courseDefinitionSource` VARCHAR(72) NULL;

-- AlterTable
ALTER TABLE `Class` ADD COLUMN `courseImportExternalId` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `CourseMap` ADD COLUMN `rendering` JSON NULL;

-- AlterTable
ALTER TABLE `Control` ADD COLUMN `description` TEXT NULL,
    ADD COLUMN `positions` JSON NULL,
    ADD COLUMN `radioManual` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `Course` ADD COLUMN `archivedAt` DATETIME(3) NULL,
    ADD COLUMN `importSource` VARCHAR(64) NULL;

-- CreateTable
CREATE TABLE `ClassCourseVariant` (
    `classId` INTEGER UNSIGNED NOT NULL,
    `courseId` INTEGER UNSIGNED NOT NULL,

    INDEX `ClassCourseVariant_courseId_idx`(`courseId`),
    PRIMARY KEY (`classId`, `courseId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Class_event_course_import_uq` ON `Class`(`eventId`, `courseImportExternalId`);

-- CreateIndex
CREATE UNIQUE INDEX `Course_event_source_external_uq` ON `Course`(`eventId`, `importSource`, `externalId`);

-- AddForeignKey
ALTER TABLE `ClassCourseVariant` ADD CONSTRAINT `ClassCourseVariant_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `Class`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClassCourseVariant` ADD CONSTRAINT `ClassCourseVariant_courseId_fkey` FOREIGN KEY (`courseId`) REFERENCES `Course`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- Preserve current relationships and existing legacy authority.
INSERT INTO `ClassCourseVariant` (`classId`, `courseId`)
SELECT `id`, `courseId` FROM `Class` WHERE `courseId` IS NOT NULL;
UPDATE `Event` SET `courseDefinitionSource` = 'iof'
WHERE EXISTS (SELECT 1 FROM `Course` WHERE `Course`.`eventId` = `Event`.`id`);
