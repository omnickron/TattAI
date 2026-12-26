-- CreateEnum
CREATE TYPE "ProfileTheme" AS ENUM ('LIGHT', 'DARK');
-- CreateEnum
CREATE TYPE "ProfileFont" AS ENUM ('MODERN', 'CLASSIC', 'BOLD', 'MONO', 'SCRIPT');
-- CreateTable
CREATE TABLE "PublicProfile" (
    "id" TEXT NOT NULL,
    "tattooerId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "displayName" TEXT NOT NULL,
    "headline" TEXT,
    "bio" TEXT,
    "styles" TEXT[],
    "accentColor" TEXT NOT NULL DEFAULT '#111111',
    "theme" "ProfileTheme" NOT NULL DEFAULT 'LIGHT',
    "font" "ProfileFont" NOT NULL DEFAULT 'MODERN',
    "instagram" TEXT,
    "studioName" TEXT,
    "studioAddress" TEXT,
    "studioWebsite" TEXT,
    "requestsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "avatarImageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PublicProfile_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "PublicProfileImage" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "caption" TEXT,
    "inGallery" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PublicProfileImage_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "PublicProfile_tattooerId_key" ON "PublicProfile"("tattooerId");
-- CreateIndex
CREATE UNIQUE INDEX "PublicProfile_slug_key" ON "PublicProfile"("slug");
-- CreateIndex
CREATE INDEX "PublicProfileImage_profileId_position_idx" ON "PublicProfileImage"("profileId", "position");
-- AddForeignKey
ALTER TABLE "PublicProfile" ADD CONSTRAINT "PublicProfile_tattooerId_fkey" FOREIGN KEY ("tattooerId") REFERENCES "TattooerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "PublicProfileImage" ADD CONSTRAINT "PublicProfileImage_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "PublicProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
