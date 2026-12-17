-- CreateTable
CREATE TABLE "PinBoard" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'teal',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PinBoard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PinItem" (
    "id" TEXT NOT NULL,
    "boardId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "body" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PinItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PinChecklistStep" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "hint" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMP(3),
    "doneByName" TEXT,

    CONSTRAINT "PinChecklistStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PinItem_boardId_createdAt_idx" ON "PinItem"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "PinItem_pinned_idx" ON "PinItem"("pinned");

-- CreateIndex
CREATE INDEX "PinChecklistStep_itemId_position_idx" ON "PinChecklistStep"("itemId", "position");

-- AddForeignKey
ALTER TABLE "PinItem" ADD CONSTRAINT "PinItem_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "PinBoard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PinChecklistStep" ADD CONSTRAINT "PinChecklistStep_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PinItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
