CREATE TABLE "CopilotSettings" (
  "scope" TEXT PRIMARY KEY,
  "settings" JSONB NOT NULL
);

CREATE TABLE "CopilotUsage" (
  "customerId" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "tokens" BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY ("customerId", "month"),
  CHECK ("tokens" >= 0)
);
