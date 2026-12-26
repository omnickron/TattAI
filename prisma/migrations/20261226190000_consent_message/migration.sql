-- AlterEnum
ALTER TYPE "TemplatePurpose" ADD VALUE 'CONSENT';
-- AlterTable
ALTER TABLE "ConsentForm" ADD COLUMN     "messageText" TEXT;
