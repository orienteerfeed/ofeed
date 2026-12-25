-- Consolidate the legacy hundredthPrecision flag into Event.timingPrecision.
-- Events that measured hundredths keep doing so; everything else stays SECONDS.
UPDATE `Event` SET `timingPrecision` = 'HUNDREDTHS' WHERE `hundredthPrecision` = true;

-- AlterTable
ALTER TABLE `Event` DROP COLUMN `hundredthPrecision`;
