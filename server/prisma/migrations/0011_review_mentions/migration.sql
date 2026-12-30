CREATE TABLE "ReviewMention" (
    "commentId" TEXT NOT NULL REFERENCES "ConfigurationCanvasComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "handle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    PRIMARY KEY ("commentId", "userId")
);
CREATE INDEX "ReviewMention_userId_readAt_createdAt_idx" ON "ReviewMention"("userId", "readAt", "createdAt");
