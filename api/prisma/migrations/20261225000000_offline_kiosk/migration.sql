-- Written by hand: Prisma could rebuild time_entries, which drops the partial unique index
-- "time_entries_one_open_per_user". Only adds columns and tables, so v0.9.0 still runs on it.
ALTER TABLE "time_entries" ADD COLUMN "clockInReceivedAt" DATETIME;
ALTER TABLE "time_entries" ADD COLUMN "clockOutReceivedAt" DATETIME;
ALTER TABLE "time_entries" ADD COLUMN "flags" TEXT NOT NULL DEFAULT '';
ALTER TABLE "time_entries" ADD COLUMN "autoCloseDueAt" DATETIME;

ALTER TABLE "devices" ADD COLUMN "lastSyncAt" DATETIME;
ALTER TABLE "devices" ADD COLUMN "pendingCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "pin_keys" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "publicKey" TEXT NOT NULL,
    "privateKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "kiosk_punches" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "punchedAt" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL,
    "deviceId" TEXT NOT NULL,
    "flags" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    CONSTRAINT "kiosk_punches_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kiosk_punches_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "kiosk_punches_status_punchedAt_idx" ON "kiosk_punches"("status", "punchedAt");
