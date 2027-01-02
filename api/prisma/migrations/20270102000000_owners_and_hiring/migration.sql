-- Only adds tables, so the previous release still runs on it. No existing table is touched:
-- accounts, passwords and PINs stay, and time_entries keeps its partial unique index
-- "time_entries_one_open_per_user".

-- CreateTable
CREATE TABLE "main_owner" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    CONSTRAINT "main_owner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "owner_invitations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "wrongTries" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "acceptedAt" DATETIME,
    "cancelledAt" DATETIME,
    CONSTRAINT "owner_invitations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "owner_events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "at" DATETIME NOT NULL,
    "action" TEXT NOT NULL,
    "byId" TEXT,
    "by" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "unlocks" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "at" DATETIME NOT NULL,
    "byId" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "name" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "employee_links" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "cancelledAt" DATETIME,
    "takenEmails" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "employee_links_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "employee_applications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "linkId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "sentAt" DATETIME NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "passwordHash" TEXT,
    "pinHash" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "emergencyName" TEXT,
    "emergencyPhone" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "userId" TEXT,
    CONSTRAINT "employee_applications_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "employee_links" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "employee_applications_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "personal_details" (
    "staffId" TEXT NOT NULL PRIMARY KEY,
    "phone" TEXT,
    "address" TEXT,
    "emergencyName" TEXT,
    "emergencyPhone" TEXT,
    CONSTRAINT "personal_details_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "main_owner_userId_key" ON "main_owner"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invitations_tokenHash_key" ON "owner_invitations"("tokenHash");

-- CreateIndex
CREATE INDEX "owner_invitations_email_idx" ON "owner_invitations"("email");

-- CreateIndex
CREATE UNIQUE INDEX "employee_links_tokenHash_key" ON "employee_links"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "employee_applications_linkId_key" ON "employee_applications"("linkId");

-- CreateIndex
CREATE INDEX "employee_applications_status_email_idx" ON "employee_applications"("status", "email");


-- The owner account made first becomes the main owner. Keep this the same as oldestOwner() in
-- src/mainOwner.ts, which shows the owner beforehand who it will be.
INSERT INTO "main_owner" ("id", "userId")
SELECT 'main', "id" FROM "users" WHERE "role" = 'owner'
ORDER BY CASE typeof("createdAt") WHEN 'text' THEN CAST(strftime('%s', "createdAt") AS INTEGER) * 1000 ELSE "createdAt" END, rowid
LIMIT 1;
