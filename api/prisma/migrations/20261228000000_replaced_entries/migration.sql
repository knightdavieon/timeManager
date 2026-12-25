-- Only adds a table, so the previous release still runs on it. time_entries is not touched, which
-- keeps its partial unique index "time_entries_one_open_per_user".

-- CreateTable
CREATE TABLE "replaced_entries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "clockIn" DATETIME NOT NULL,
    "clockOut" DATETIME,
    "autoClosed" BOOLEAN NOT NULL,
    "clockInReceivedAt" DATETIME,
    "clockOutReceivedAt" DATETIME,
    "flags" TEXT NOT NULL,
    "autoCloseDueAt" DATETIME,
    "deviceId" TEXT,
    CONSTRAINT "replaced_entries_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "correction_requests" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "replaced_entries_requestId_idx" ON "replaced_entries"("requestId");
