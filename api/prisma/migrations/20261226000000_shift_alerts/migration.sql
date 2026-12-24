-- Only adds a table, so the previous release still runs on it. time_entries is not touched, which
-- keeps its partial unique index "time_entries_one_open_per_user".

-- CreateTable
CREATE TABLE "shift_alerts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shiftId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attemptedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "shift_alerts_shiftId_chatId_key" ON "shift_alerts"("shiftId", "chatId");
