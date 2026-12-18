-- หนังสือแจ้งรายการหักประจำเดือน: one row per letter (lib/deductionLetter.ts).
CREATE TABLE "DeductionLetter" (
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "recipient" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeductionLetter_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeductionLetter_position_idx" ON "DeductionLetter"("position");
