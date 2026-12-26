-- AlterEnum
ALTER TYPE "LeadSource" ADD VALUE 'PROFILE';

-- System campaign "Profil": requests from the public tattooer profiles (bot off by default)
INSERT INTO "Campaign" ("id", "name", "kind", "status", "isFallback", "botEnabled", "description", "updatedAt")
VALUES ('profile', 'Profil', 'META', 'ACTIVE', false, false,
        'Anfragen über „Termin anfragen“ auf den Profilseiten der Tätowierer.', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
