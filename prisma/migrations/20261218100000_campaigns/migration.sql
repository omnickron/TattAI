-- Campaigns (decision of 18.12.2026): several campaigns over one WhatsApp number.

-- CreateEnum
CREATE TYPE "CampaignKind" AS ENUM ('META', 'DIRECT');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CampaignKind" NOT NULL DEFAULT 'META',
    "status" "CampaignStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "isFallback" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignForm" (
    "metaFormId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "label" TEXT,
    "autoAssigned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignForm_pkey" PRIMARY KEY ("metaFormId")
);

-- System row "Ohne Kampagne" and the running campaign "Gewinnspiel" (all existing Meta leads)
INSERT INTO "Campaign" ("id", "name", "kind", "status", "isFallback", "updatedAt")
VALUES ('direct', 'Ohne Kampagne', 'DIRECT', 'ACTIVE', false, CURRENT_TIMESTAMP),
       ('gewinnspiel', 'Gewinnspiel', 'META', 'ACTIVE', true, CURRENT_TIMESTAMP);

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN "campaignId" TEXT NOT NULL DEFAULT 'direct';
UPDATE "Lead" SET "campaignId" = 'gewinnspiel' WHERE "source" = 'META_LEAD_AD';

-- Forms seen so far belong to "Gewinnspiel"
INSERT INTO "CampaignForm" ("metaFormId", "campaignId")
SELECT DISTINCT "metaFormId", 'gewinnspiel' FROM "Lead" WHERE "metaFormId" IS NOT NULL;

-- CreateIndex
CREATE INDEX "CampaignForm_campaignId_idx" ON "CampaignForm"("campaignId");

-- CreateIndex
CREATE INDEX "Lead_campaignId_idx" ON "Lead"("campaignId");

-- AddForeignKey
ALTER TABLE "CampaignForm" ADD CONSTRAINT "CampaignForm_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
