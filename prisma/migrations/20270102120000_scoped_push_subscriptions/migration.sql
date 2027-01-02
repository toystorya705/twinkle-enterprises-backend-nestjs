ALTER TABLE "PushSubscription"
ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'CUSTOMERS';

-- Preserve existing admin registrations when adding the audience scope.
UPDATE "PushSubscription" AS ps
SET "audience" = 'ADMINS'
WHERE ps."userId" IN (
  SELECT u.id
  FROM "User" AS u
  LEFT JOIN "Role" AS r ON r.id = u."roleId"
  WHERE LOWER(COALESCE(r.name, '')) IN ('admin', 'super admin', 'super_admin')
     OR EXISTS (
       SELECT 1
       FROM "UserRole" AS ur
       INNER JOIN "Role" AS rr ON rr.id = ur."roleId"
       WHERE ur."userId" = u.id
         AND LOWER(rr.name) IN ('admin', 'super admin', 'super_admin')
     )
);

DROP INDEX IF EXISTS "PushSubscription_endpoint_key";
CREATE UNIQUE INDEX "PushSubscription_endpoint_audience_key"
ON "PushSubscription"("endpoint", "audience");

CREATE INDEX "PushSubscription_audience_idx" ON "PushSubscription"("audience");
