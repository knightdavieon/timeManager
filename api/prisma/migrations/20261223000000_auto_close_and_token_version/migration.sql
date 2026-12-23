-- Written by hand: Prisma would rebuild both tables, which drops the partial
-- unique index "time_entries_one_open_per_user".
ALTER TABLE "users" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "time_entries" ADD COLUMN "autoClosed" BOOLEAN NOT NULL DEFAULT false;
