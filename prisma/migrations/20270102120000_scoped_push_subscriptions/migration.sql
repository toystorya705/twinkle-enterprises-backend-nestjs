ALTER TABLE "PushSubscription"
ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'CUSTOMERS';

DROP INDEX IF EXISTS "PushSubscription_endpoint_key";
CREATE UNIQUE INDEX "PushSubscription_endpoint_audience_key"
ON "PushSubscription"("endpoint", "audience");

CREATE INDEX "PushSubscription_audience_idx" ON "PushSubscription"("audience");
