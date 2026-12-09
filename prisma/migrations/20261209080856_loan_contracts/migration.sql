-- CreateTable
CREATE TABLE "ContractImport" (
    "id" TEXT NOT NULL,
    "fileName" TEXT,
    "rows" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanContract" (
    "contractNo" TEXT NOT NULL,
    "memberNumber" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "approvedAmount" DOUBLE PRECISION,
    "balance" DOUBLE PRECISION,

    CONSTRAINT "LoanContract_pkey" PRIMARY KEY ("contractNo")
);

-- CreateIndex
CREATE INDEX "LoanContract_memberNumber_idx" ON "LoanContract"("memberNumber");
