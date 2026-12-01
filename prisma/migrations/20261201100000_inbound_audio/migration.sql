-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "audioAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "audioError" TEXT,
ADD COLUMN     "audioPath" TEXT,
ADD COLUMN     "audioStatus" TEXT,
ADD COLUMN     "audioWaMediaId" TEXT;


-- Audio messages received so far: download them now (Meta keeps media about 30 days)
UPDATE "Message"
SET "audioWaMediaId" = "payload"->'audio'->>'id', "audioStatus" = 'PENDING',
    "body" = CASE WHEN "body" = '[audio]' THEN '[Sprachnachricht]' ELSE "body" END
WHERE "direction" = 'INBOUND' AND "payload"->'audio'->>'id' IS NOT NULL;
