-- AlterTable
ALTER TABLE "PinItem" ADD COLUMN     "fileKey" TEXT,
ADD COLUMN     "fileName" TEXT,
ADD COLUMN     "fileSize" INTEGER,
ADD COLUMN     "fileType" TEXT,
ADD COLUMN     "memberData" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StaffUser" ADD COLUMN     "pinoraMemberData" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PinLineFile" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT,
    "messageId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT,
    "fileSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PinLineFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PinLineFile_messageId_key" ON "PinLineFile"("messageId");

-- CreateIndex
CREATE INDEX "PinLineFile_groupId_userId_createdAt_idx" ON "PinLineFile"("groupId", "userId", "createdAt");
