-- CreateEnum
CREATE TYPE "TattooInterest" AS ENUM ('YES', 'MAYBE', 'NO');

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "contactId" TEXT;

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneE164" TEXT,
    "email" TEXT,
    "instagram" TEXT,
    "style" TEXT,
    "moreTattoos" "TattooInterest",
    "favoriteTattooerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactPhoto" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "caption" TEXT,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Contact_phoneE164_key" ON "Contact"("phoneE164");

-- CreateIndex
CREATE INDEX "ContactPhoto_contactId_idx" ON "ContactPhoto"("contactId");

-- CreateIndex
CREATE INDEX "Lead_contactId_idx" ON "Lead"("contactId");

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_favoriteTattooerId_fkey" FOREIGN KEY ("favoriteTattooerId") REFERENCES "TattooerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactPhoto" ADD CONSTRAINT "ContactPhoto_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill (decision of 18.12.2026): one contact per phone number, named and mailed like the
-- newest inquiry; inquiries without a number get a contact of their own. Bot test leads stay out.
INSERT INTO "Contact" ("id", "name", "phoneE164", "email", "createdAt", "updatedAt")
SELECT 'ct_' || md5(l."phoneE164"), l."name", l."phoneE164",
       (SELECT e."email" FROM "Lead" e
         WHERE e."phoneE164" = l."phoneE164" AND e."email" IS NOT NULL AND NOT e."isTest"
         ORDER BY e."createdAt" DESC LIMIT 1),
       (SELECT min(f."createdAt") FROM "Lead" f WHERE f."phoneE164" = l."phoneE164"),
       now()
FROM (
  SELECT DISTINCT ON ("phoneE164") "phoneE164", "name"
  FROM "Lead"
  WHERE "phoneE164" IS NOT NULL AND NOT "isTest"
  ORDER BY "phoneE164", "createdAt" DESC
) l;

UPDATE "Lead" SET "contactId" = 'ct_' || md5("phoneE164")
WHERE "phoneE164" IS NOT NULL AND NOT "isTest";

INSERT INTO "Contact" ("id", "name", "email", "createdAt", "updatedAt")
SELECT 'ct_' || "id", "name", "email", "createdAt", now()
FROM "Lead" WHERE "phoneE164" IS NULL AND NOT "isTest";

UPDATE "Lead" SET "contactId" = 'ct_' || "id" WHERE "phoneE164" IS NULL AND NOT "isTest";
