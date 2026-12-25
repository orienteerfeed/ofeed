-- Populated database at the schema of develop before ADR 0034 (Event.authorId,
-- no EventOwnershipReview). Fixture data only; no real credentials.
INSERT INTO Sport (id, name) VALUES (9001, 'upgrade-sport');
INSERT INTO Currency (id, name, iso4217Alpha3, updatedAt) VALUES (9001, 'Upgrade fixture', 'ZZU', NOW(3));

INSERT INTO User (id, email, firstname, lastname, password, active, updatedAt, deletedAt) VALUES
 (9001, 'u1@upgrade.invalid', 'One',   'Creator',  'x', 1, NOW(3), NULL),
 (9002, 'u2@upgrade.invalid', 'Two',   'Owner',    'x', 1, NOW(3), NULL),
 (9003, 'u3@upgrade.invalid', 'Three', 'Director', 'x', 1, NOW(3), NULL),
 (9004, 'u4@upgrade.invalid', 'Four',  'Deleted',  'x', 0, NOW(3), NOW(3)),
 (9005, 'u5@upgrade.invalid', 'Five',  'Unverified', 'x', 0, NOW(3), NULL);

INSERT INTO Event (id, sportId, currencyId, name, date, updatedAt, authorId) VALUES
 ('up-e1', 9001, 9001, 'creator only',           NOW(3), NOW(3), 9001),
 ('up-e2', 9001, 9001, 'owner already member',   NOW(3), NOW(3), 9002),
 ('up-e3', 9001, 9001, 'no creator',             NOW(3), NOW(3), NULL),
 ('up-e4', 9001, 9001, 'deleted creator',        NOW(3), NOW(3), 9004),
 ('up-e5', 9001, 9001, 'two owners',             NOW(3), NOW(3), 9001),
 ('up-e6', 9001, 9001, 'unverified creator',     NOW(3), NOW(3), 9005);

INSERT INTO EventMember (id, eventId, userId, invitedById, createdAt, updatedAt) VALUES
 ('m-e2-owner',    'up-e2', 9002, NULL, NOW(3), NOW(3)),
 ('m-e2-director', 'up-e2', 9003, 9002, NOW(3), NOW(3)),
 ('m-e4-owner',    'up-e4', 9004, NULL, NOW(3), NOW(3)),
 ('m-e5-a',        'up-e5', 9001, NULL, NOW(3), NOW(3)),
 ('m-e5-b',        'up-e5', 9002, NULL, NOW(3), NOW(3));
INSERT INTO EventMemberRole (id, memberId, role) VALUES
 ('r-e2-owner',    'm-e2-owner',    'OWNER'),
 ('r-e2-director', 'm-e2-director', 'EVENT_DIRECTOR'),
 ('r-e4-owner',    'm-e4-owner',    'OWNER'),
 ('r-e5-a',        'm-e5-a',        'OWNER'),
 ('r-e5-b',        'm-e5-b',        'OWNER');

INSERT INTO Class (id, eventId, name) VALUES (9001, 'up-e1', 'H21'), (9002, 'up-e2', 'D21');
INSERT INTO Competitor (id, classId, firstname, lastname, registration, card) VALUES
 (9001, 9001, 'Anna', 'Runner', 'UPG0001', 8800001),
 (9002, 9002, 'Bob',  'Runner', 'UPG0002', 8800002);
INSERT INTO Course (id, eventId, name, updatedAt) VALUES (9001, 'up-e1', 'Course A', NOW(3));
INSERT INTO Entry (id, eventId, paymentReference, contactEmail, contactFirstname, contactLastname, totalAmount, currency, updatedAt)
 VALUES ('up-entry-1', 'up-e1', 'UPG0000001', 'c@upgrade.invalid', 'C', 'Contact', 100, 'ZZU', NOW(3));
