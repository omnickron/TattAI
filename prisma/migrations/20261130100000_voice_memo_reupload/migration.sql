-- Voice memos were uploaded to Meta as bare "audio/ogg" and not delivered (131053).
-- Upload them again with the codec, and plan the failed first-reply sends once more
-- (the worker sends them only while the customer's 24-hour window is open).
UPDATE "VoiceMemo" SET "waMediaId" = NULL, "waMediaUploadedAt" = NULL;

UPDATE "VoiceMemoSend" s
SET "status" = 'QUEUED', "attempts" = 0, "lastError" = 'Zustellfehler 131053 – erneut geplant'
WHERE s."status" = 'SENT'
  AND EXISTS (
    SELECT 1 FROM "Message" m
    WHERE m."leadId" = s."leadId"
      AND m."voiceMemoId" = s."voiceMemoId"
      AND m."status" = 'failed'
      AND m."errorCode" = 131053
  )
  AND NOT EXISTS (
    SELECT 1 FROM "Message" ok
    WHERE ok."leadId" = s."leadId"
      AND ok."voiceMemoId" = s."voiceMemoId"
      AND ok."status" IN ('sent', 'delivered', 'read')
      AND ok."errorCode" IS NULL
      AND ok."sentAt" > (SELECT max(f."sentAt") FROM "Message" f
                         WHERE f."leadId" = s."leadId" AND f."voiceMemoId" = s."voiceMemoId"
                           AND f."status" = 'failed')
  );
