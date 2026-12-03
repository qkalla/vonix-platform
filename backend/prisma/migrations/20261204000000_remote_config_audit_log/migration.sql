CREATE TABLE IF NOT EXISTS "AppRemoteConfig" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "maintenanceServices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "maintenanceMessage" TEXT,
    "testerAllowlist" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "minAppVersion" TEXT,
    "latestAppVersion" TEXT,
    "forceUpdate" BOOLEAN NOT NULL DEFAULT false,
    "seasonalTheme" TEXT NOT NULL DEFAULT 'DEFAULT',
    "seasonalThemeStartsAt" TIMESTAMP(3),
    "seasonalThemeEndsAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AppRemoteConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "metadata" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
