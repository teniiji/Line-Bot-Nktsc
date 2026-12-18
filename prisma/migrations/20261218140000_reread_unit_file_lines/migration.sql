-- Read every deduction file's lines again: they now include the blocks of
-- its main page as well as its สรุป page (lib/summarySheet.ts).
UPDATE "DeductionUnitFile" SET "summary" = NULL;
