-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "assignedTattooerId" TEXT,
ADD COLUMN     "knownCustomerAt" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_assignedTattooerId_fkey" FOREIGN KEY ("assignedTattooerId") REFERENCES "TattooerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

