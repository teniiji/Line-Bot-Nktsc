-- The round view (GET /api/statement-rounds/[id]) looks rows up by columns
-- no index led with, so each of these scanned its whole table on every open
-- of เทียบ Statement — and got slower as months accumulated.

-- Same payment counted in another round / stand-ins for one sender.
CREATE INDEX "StatementTransfer_fingerprint_idx" ON "StatementTransfer"("fingerprint");
CREATE INDEX "StatementTransfer_accountNumber_idx" ON "StatementTransfer"("accountNumber");

-- A round's members' slips and daily-page recordings.
CREATE INDEX "Expense_memberNumber_idx" ON "Expense"("memberNumber");

-- Shares of unit-paid lines, by member.
CREATE INDEX "StatementLineSplit_memberNumber_idx" ON "StatementLineSplit"("memberNumber");

-- A recorded row's bank line, by fingerprint without the account.
CREATE INDEX "StatementLine_fingerprint_idx" ON "StatementLine"("fingerprint");
