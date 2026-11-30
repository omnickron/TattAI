-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "pinDueOn" DATE,
ADD COLUMN     "pinNote" TEXT,
ADD COLUMN     "pinnedAt" TIMESTAMP(3),
ADD COLUMN     "pinnedById" TEXT;

