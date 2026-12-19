-- The bot only handles campaign inquiries until their first appointment (decision of 19.12.2026).
-- Existing chats outside that scope are handed to the team for good.
UPDATE "Lead" l
SET "botEnabled" = false, "botDisabledAt" = now(), "botDisabledReason" = 'NO_CAMPAIGN', "botDisabledById" = NULL
FROM "Campaign" c
WHERE c.id = l."campaignId" AND c.kind <> 'META' AND l."botEnabled" = true;

UPDATE "Lead" l
SET "botEnabled" = false, "botDisabledAt" = now(), "botDisabledReason" = 'BOOKED', "botDisabledById" = NULL
WHERE l."botEnabled" = true
  AND EXISTS (SELECT 1 FROM "Consultation" co WHERE co."leadId" = l.id);
