-- Per-campaign settings (decision of 18.12.2026): opening messages, follow-ups, voice memo,
-- reminders, after-consultation messages, bot notes and fairness move to the campaign.
-- Everything that exists today belongs to "Gewinnspiel"; reminders and after-consultation
-- messages are copied to "Ohne Kampagne" as well, so manual contacts keep getting them.

-- Campaign fields
ALTER TABLE "Campaign" ADD COLUMN "botNotes" TEXT,
ADD COLUMN "fairnessWindowDays" INTEGER NOT NULL DEFAULT 28,
ADD COLUMN "firstContactTemplateId" TEXT,
ADD COLUMN "firstReplyVoiceMemoId" TEXT;

UPDATE "Campaign" c SET
  "firstContactTemplateId" = m."firstContactTemplateId",
  "firstReplyVoiceMemoId" = m."firstReplyVoiceMemoId"
FROM "MessagingSettings" m WHERE m."id" = 1 AND c."id" = 'gewinnspiel';

UPDATE "Campaign" c SET "fairnessWindowDays" = f."windowDays"
FROM "FairnessConfig" f WHERE f."id" = 1 AND c."id" = 'gewinnspiel';

ALTER TABLE "MessagingSettings" DROP CONSTRAINT "MessagingSettings_firstReplyVoiceMemoId_fkey";
ALTER TABLE "MessagingSettings" DROP COLUMN "firstContactTemplateId",
DROP COLUMN "firstReplyVoiceMemoId";
DROP TABLE "FairnessConfig";

-- Rule tables
DROP INDEX "AfterConsultationRule_hoursAfter_condition_key";
DROP INDEX "FollowUpStep_position_key";
DROP INDEX "IntroStep_position_key";
DROP INDEX "ReminderRule_hoursBefore_key";

ALTER TABLE "IntroStep" ADD COLUMN "campaignId" TEXT NOT NULL DEFAULT 'gewinnspiel';
ALTER TABLE "FollowUpStep" ADD COLUMN "campaignId" TEXT NOT NULL DEFAULT 'gewinnspiel';
ALTER TABLE "ReminderRule" ADD COLUMN "campaignId" TEXT NOT NULL DEFAULT 'gewinnspiel';
ALTER TABLE "AfterConsultationRule" ADD COLUMN "campaignId" TEXT NOT NULL DEFAULT 'gewinnspiel';
ALTER TABLE "IntroStep" ALTER COLUMN "campaignId" DROP DEFAULT;
ALTER TABLE "FollowUpStep" ALTER COLUMN "campaignId" DROP DEFAULT;
ALTER TABLE "ReminderRule" ALTER COLUMN "campaignId" DROP DEFAULT;
ALTER TABLE "AfterConsultationRule" ALTER COLUMN "campaignId" DROP DEFAULT;

INSERT INTO "ReminderRule" ("id", "campaignId", "hoursBefore", "templateId", "phoneTemplateId", "createdAt")
SELECT 'direct-' || "id", 'direct', "hoursBefore", "templateId", "phoneTemplateId", "createdAt"
FROM "ReminderRule" WHERE "campaignId" = 'gewinnspiel';

INSERT INTO "AfterConsultationRule" ("id", "campaignId", "hoursAfter", "condition", "templateId", "createdAt")
SELECT 'direct-' || "id", 'direct', "hoursAfter", "condition", "templateId", "createdAt"
FROM "AfterConsultationRule" WHERE "campaignId" = 'gewinnspiel';

-- Fairness shares per campaign
ALTER TABLE "FairnessShare" DROP CONSTRAINT "FairnessShare_pkey";
ALTER TABLE "FairnessShare" ADD COLUMN "campaignId" TEXT NOT NULL DEFAULT 'gewinnspiel';
ALTER TABLE "FairnessShare" ALTER COLUMN "campaignId" DROP DEFAULT;
ALTER TABLE "FairnessShare" ADD CONSTRAINT "FairnessShare_pkey" PRIMARY KEY ("campaignId", "tattooerId");

CREATE UNIQUE INDEX "AfterConsultationRule_campaignId_hoursAfter_condition_key" ON "AfterConsultationRule"("campaignId", "hoursAfter", "condition");
CREATE UNIQUE INDEX "FollowUpStep_campaignId_position_key" ON "FollowUpStep"("campaignId", "position");
CREATE UNIQUE INDEX "IntroStep_campaignId_position_key" ON "IntroStep"("campaignId", "position");
CREATE UNIQUE INDEX "ReminderRule_campaignId_hoursBefore_key" ON "ReminderRule"("campaignId", "hoursBefore");

ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_firstContactTemplateId_fkey" FOREIGN KEY ("firstContactTemplateId") REFERENCES "WhatsAppTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_firstReplyVoiceMemoId_fkey" FOREIGN KEY ("firstReplyVoiceMemoId") REFERENCES "VoiceMemo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FairnessShare" ADD CONSTRAINT "FairnessShare_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntroStep" ADD CONSTRAINT "IntroStep_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowUpStep" ADD CONSTRAINT "FollowUpStep_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReminderRule" ADD CONSTRAINT "ReminderRule_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AfterConsultationRule" ADD CONSTRAINT "AfterConsultationRule_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
