-- CreateTable
CREATE TABLE "GuarantorImport" (
    "id" TEXT NOT NULL,
    "fileName" TEXT,
    "rows" INTEGER NOT NULL,
    "contracts" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuarantorImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanGuarantor" (
    "id" TEXT NOT NULL,
    "contractNo" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "memberNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shareCollateral" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LoanGuarantor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoanGuarantor_contractNo_idx" ON "LoanGuarantor"("contractNo");

-- CreateIndex
CREATE INDEX "LoanGuarantor_memberNumber_idx" ON "LoanGuarantor"("memberNumber");

-- CreateIndex
CREATE UNIQUE INDEX "LoanGuarantor_contractNo_seq_key" ON "LoanGuarantor"("contractNo", "seq");
