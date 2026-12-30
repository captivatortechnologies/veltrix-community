-- Legacy reports have no deployment verification evidence. Recheck before showing in sync.
ALTER TABLE "ConfigurationCanvas" ADD COLUMN "lastDriftCheckError" TEXT;
ALTER TABLE "Deployment" ADD COLUMN "lastDriftCheckAt" TIMESTAMP(3), ADD COLUMN "lastDriftCheckError" TEXT;
-- Unscoped historical incidents remain available in the global drift list.
ALTER TABLE "DriftRecord" ADD COLUMN "canvasId" TEXT;
CREATE INDEX "DriftRecord_canvas_scope_idx" ON "DriftRecord" ("customerId", "canvasId", "environmentId", "componentId", "isResolved");
