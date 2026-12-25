-- ADR 0026: cash desk operators may return money up to this amount per entry.
-- NULL (all existing events) keeps refunds with the owner and the event director.
ALTER TABLE `Event` ADD COLUMN `cashdeskRefundLimit` DECIMAL(10, 2) NULL;
