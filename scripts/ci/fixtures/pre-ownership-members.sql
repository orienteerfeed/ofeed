-- Variants injected after the branch's earlier migrations ran (they already gave
-- every creator an OWNER membership) and before the ownership migration:
-- a second member on e2 and a second OWNER on e5 (not producible by the app).
INSERT INTO EventMember (id, eventId, userId, invitedById, createdAt, updatedAt) VALUES
 ('m-e2-director', 'up-e2', 9003, 9002, NOW(3), NOW(3)),
 ('m-e5-b',        'up-e5', 9002, NULL, NOW(3), NOW(3));
INSERT INTO EventMemberRole (id, memberId, role) VALUES
 ('r-e2-director', 'm-e2-director', 'EVENT_DIRECTOR'),
 ('r-e5-b',        'm-e5-b',        'OWNER');
