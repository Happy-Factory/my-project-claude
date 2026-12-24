-- CreateTable
CREATE TABLE "TimeEntry" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "duration" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id"),
    -- Prisma cannot express CHECK constraints; the API rejects the same range with 400.
    CONSTRAINT "TimeEntry_duration_range" CHECK ("duration" BETWEEN 1 AND 86400)
);

-- CreateIndex
CREATE INDEX "TimeEntry_userId_projectId_idx" ON "TimeEntry"("userId", "projectId");

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
