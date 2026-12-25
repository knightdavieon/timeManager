-- Only adds tables, so the previous release still runs on it. time_entries is not touched, which
-- keeps its partial unique index "time_entries_one_open_per_user".

-- CreateTable
CREATE TABLE "pay_settings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cutoffDay" INTEGER NOT NULL,
    "overtimeMinimum" INTEGER NOT NULL,
    "roundingStep" INTEGER NOT NULL,
    "nightStart" TEXT NOT NULL,
    "nightEnd" TEXT NOT NULL,
    "overtimePay" INTEGER NOT NULL,
    "nightPayPerHour" INTEGER NOT NULL,
    "restDayPercent" INTEGER NOT NULL,
    "regularHolidayWorkedPercent" INTEGER NOT NULL,
    "regularHolidayOffPercent" INTEGER NOT NULL,
    "specialHolidayWorkedPercent" INTEGER NOT NULL,
    "savedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "daily_rates" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "staffId" TEXT NOT NULL,
    "dailyRate" INTEGER NOT NULL,
    "effectiveFrom" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "daily_rates_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "short_decisions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "staffId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "shortMinutes" INTEGER NOT NULL,
    "deduct" INTEGER NOT NULL,
    "decidedById" TEXT NOT NULL,
    "decidedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "short_decisions_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "short_decisions_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "holidays_date_key" ON "holidays"("date");

-- CreateIndex
CREATE INDEX "daily_rates_staffId_effectiveFrom_idx" ON "daily_rates"("staffId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "short_decisions_staffId_date_idx" ON "short_decisions"("staffId", "date");

