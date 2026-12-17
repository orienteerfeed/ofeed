-- Organisation names must be unique exactly as written. Under utf8mb4_unicode_ci
-- "Kotlarka" and "Kotlářka" collided on Organisation_event_name_uq, so two clubs
-- were merged into one row and every re-import logged organisation_change again.
-- Existing rows are already distinct under the stricter collation.
ALTER TABLE `Organisation` MODIFY `name` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL;
