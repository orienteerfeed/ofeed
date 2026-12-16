-- ADR 0022: system of record per event. Existing events stay unconfigured
-- (NULL), which keeps every import channel open as before.
ALTER TABLE `Event` ADD COLUMN `dataSource` ENUM('OFEED', 'ORIS', 'QUICKEVENT', 'MEOS', 'IOF_XML') NULL;
