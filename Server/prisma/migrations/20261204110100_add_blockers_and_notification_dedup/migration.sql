ALTER TABLE "Task"
ADD COLUMN "blockerDescription" TEXT,
ADD COLUMN "blockerResolution" TEXT,
ADD COLUMN "blockedAt" TIMESTAMP(3),
ADD COLUMN "blockerResolvedAt" TIMESTAMP(3);

ALTER TABLE "Notification"
ADD COLUMN "dedupeKey" TEXT;

CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");
