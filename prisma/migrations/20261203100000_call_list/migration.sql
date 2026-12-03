-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "callAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "callSnoozedUntil" TIMESTAMP(3),
ADD COLUMN     "lastCallAt" TIMESTAMP(3);

