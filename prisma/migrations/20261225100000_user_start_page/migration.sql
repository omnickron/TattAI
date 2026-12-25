-- CreateEnum
CREATE TYPE "StartPage" AS ENUM ('OVERVIEW', 'CALENDAR');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "startPage" "StartPage" NOT NULL DEFAULT 'OVERVIEW';

