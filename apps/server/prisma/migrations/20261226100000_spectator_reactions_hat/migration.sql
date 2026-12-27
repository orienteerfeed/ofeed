-- The `poop` reaction is retired and replaced by the positive `hat` reaction ("hats off").
-- Its rows are deleted instead of re-mapped: turning a mocking reaction into praise would
-- misrepresent what viewers chose. Counts of the other reactions are kept.
DELETE FROM `CompetitorReaction` WHERE `reaction` = 'poop';
DELETE FROM `CompetitorReactionCount` WHERE `reaction` = 'poop';

ALTER TABLE `CompetitorReaction`
  MODIFY `reaction` ENUM('like', 'heart', 'fire', 'rocket', 'hat', 'bomb', 'seeNoEvil', 'dislike') NOT NULL;

ALTER TABLE `CompetitorReactionCount`
  MODIFY `reaction` ENUM('like', 'heart', 'fire', 'rocket', 'hat', 'bomb', 'seeNoEvil', 'dislike') NOT NULL;
