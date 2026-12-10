-- AlterTable
ALTER TABLE "ReminderRule" ADD COLUMN     "phoneTemplateId" TEXT;

-- AddForeignKey
ALTER TABLE "ReminderRule" ADD CONSTRAINT "ReminderRule_phoneTemplateId_fkey" FOREIGN KEY ("phoneTemplateId") REFERENCES "WhatsAppTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

