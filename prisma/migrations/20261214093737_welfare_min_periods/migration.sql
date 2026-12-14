-- AlterTable
ALTER TABLE "CoverageSnapshot" ADD COLUMN     "welfareMinPeriods" INTEGER NOT NULL DEFAULT 20,
ALTER COLUMN "welfareCap" SET DEFAULT 500000;

-- The cap is now 500,000 (20 instalments and up × 2,500, at most 500,000).
-- Rounds still on the old default take the new one; a cap staff set to
-- anything else is theirs and stays.
UPDATE "CoverageSnapshot" SET "welfareCap" = 500000 WHERE "welfareCap" = 600000;
