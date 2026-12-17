-- CreateEnum
CREATE TYPE "ImportBatchStatus" AS ENUM ('NEEDS_MAPPING', 'READY', 'COMMITTING', 'COMMITTED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('PENDING', 'READY', 'INVALID', 'SKIPPED', 'DUPLICATE_CANDIDATE', 'COMMITTED');

-- CreateEnum
CREATE TYPE "ImportRowDirection" AS ENUM ('DEBIT', 'CREDIT');

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN "importRowId" TEXT,
ADD COLUMN "externalRef" TEXT,
ADD COLUMN "importFingerprint" TEXT;

-- AlterTable
ALTER TABLE "Income" ADD COLUMN "importRowId" TEXT,
ADD COLUMN "externalRef" TEXT,
ADD COLUMN "importFingerprint" TEXT;

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "storedFilename" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "status" "ImportBatchStatus" NOT NULL,
    "mapping" JSONB,
    "detectedHeaders" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "readyCount" INTEGER NOT NULL DEFAULT 0,
    "invalidCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "committedCount" INTEGER NOT NULL DEFAULT 0,
    "commitIdempotencyKey" TEXT,
    "committedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "result" JSONB,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "transactionDate" TIMESTAMP(3),
    "description" TEXT,
    "merchant" TEXT,
    "amount" DECIMAL(12,2),
    "direction" "ImportRowDirection",
    "externalRef" TEXT,
    "fingerprint" TEXT,
    "categoryId" TEXT,
    "status" "ImportRowStatus" NOT NULL,
    "reviewAction" TEXT,
    "validationErrors" JSONB NOT NULL,
    "duplicateExpenseId" TEXT,
    "duplicateIncomeId" TEXT,
    "committedExpenseId" TEXT,
    "committedIncomeId" TEXT,
    "batchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Expense_importRowId_key" ON "Expense"("importRowId");

-- CreateIndex
CREATE INDEX "Expense_userId_accountId_importFingerprint_idx" ON "Expense"("userId", "accountId", "importFingerprint");

-- CreateIndex
CREATE INDEX "Expense_userId_accountId_externalRef_idx" ON "Expense"("userId", "accountId", "externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "Income_importRowId_key" ON "Income"("importRowId");

-- CreateIndex
CREATE INDEX "Income_userId_accountId_importFingerprint_idx" ON "Income"("userId", "accountId", "importFingerprint");

-- CreateIndex
CREATE INDEX "Income_userId_accountId_externalRef_idx" ON "Income"("userId", "accountId", "externalRef");

-- CreateIndex
CREATE INDEX "ImportBatch_userId_createdAt_idx" ON "ImportBatch"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ImportBatch_userId_status_idx" ON "ImportBatch"("userId", "status");

-- CreateIndex
CREATE INDEX "ImportBatch_userId_accountId_sha256_idx" ON "ImportBatch"("userId", "accountId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_batchId_rowNumber_key" ON "ImportRow"("batchId", "rowNumber");

-- CreateIndex
CREATE INDEX "ImportRow_batchId_status_idx" ON "ImportRow"("batchId", "status");

-- CreateIndex
CREATE INDEX "ImportRow_fingerprint_idx" ON "ImportRow"("fingerprint");

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
