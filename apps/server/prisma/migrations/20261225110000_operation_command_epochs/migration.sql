-- ADR 0034: epochs the offline command was evaluated against.
ALTER TABLE `OperationCommand`
    ADD COLUMN `authorityEpoch` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    ADD COLUMN `dataEpoch` INTEGER UNSIGNED NOT NULL DEFAULT 1;

CREATE INDEX `OperationCommand_eventId_dataEpoch_serverSequence_idx` ON `OperationCommand`(`eventId`, `dataEpoch`, `serverSequence`);
