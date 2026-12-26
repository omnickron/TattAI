-- CreateTable
CREATE TABLE "ConsentForm" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL DEFAULT 'Einverständniserklärung',
    "fields" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConsentForm_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "tattooBookingId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "formTitle" TEXT,
    "fields" JSONB,
    "answers" JSONB,
    "signature" TEXT,
    "submittedIp" TEXT,
    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "ConsentRecord_token_key" ON "ConsentRecord"("token");
-- CreateIndex
CREATE INDEX "ConsentRecord_tattooBookingId_idx" ON "ConsentRecord"("tattooBookingId");
-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_tattooBookingId_fkey" FOREIGN KEY ("tattooBookingId") REFERENCES "TattooBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
