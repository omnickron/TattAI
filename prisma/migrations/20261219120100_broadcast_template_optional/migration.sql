-- DropForeignKey
ALTER TABLE "Broadcast" DROP CONSTRAINT "Broadcast_templateId_fkey";

-- AlterTable
ALTER TABLE "Broadcast" ALTER COLUMN "templateId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "Broadcast" ADD CONSTRAINT "Broadcast_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WhatsAppTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

