-- Only adds tables, so the previous release still runs on it. time_entries is not touched, which
-- keeps its partial unique index "time_entries_one_open_per_user".

-- CreateTable
CREATE TABLE "document_versions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "type" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "requireResign" BOOLEAN NOT NULL,
    "publishedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "document_signatures" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "signature" BLOB NOT NULL,
    "signedAt" DATETIME NOT NULL,
    CONSTRAINT "document_signatures_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "employment_details" (
    "staffId" TEXT NOT NULL PRIMARY KEY,
    "position" TEXT,
    "startDate" TEXT,
    "employmentType" TEXT,
    CONSTRAINT "employment_details_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_type_version_key" ON "document_versions"("type", "version");

-- CreateIndex
CREATE UNIQUE INDEX "document_signatures_staffId_type_version_key" ON "document_signatures"("staffId", "type", "version");

