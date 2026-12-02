-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "voiceFallbackAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VoiceMemo" ADD COLUMN     "fallbackText" TEXT;


-- Failures before this release are not handled again (no flood of texts or handovers)
UPDATE "Message" SET "voiceFallbackAt" = now()
WHERE "voiceMemoId" IS NOT NULL AND "status" = 'failed';
