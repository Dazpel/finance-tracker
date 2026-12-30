-- CreateTable
CREATE TABLE "PlaidTransactionDetail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "transaction_id" TEXT NOT NULL,
    "merchant_name" TEXT,
    "original_description" TEXT,
    "authorized_date" TEXT,
    "authorized_datetime" TIMESTAMP(3),
    "datetime" TIMESTAMP(3),
    "logo_url" TEXT,
    "website" TEXT,
    "merchant_entity_id" TEXT,
    "merchant_category_code" TEXT,
    "payment_channel" TEXT,
    "transaction_code" TEXT,
    "check_number" TEXT,
    "iso_currency_code" TEXT,
    "unofficial_currency_code" TEXT,
    "pfc_primary" TEXT,
    "pfc_detailed" TEXT,
    "pfc_confidence_level" TEXT,
    "pfc_version" TEXT,
    "pfc_icon_url" TEXT,
    "payment_reference_number" TEXT,
    "payment_method" TEXT,
    "payment_processor" TEXT,
    "location" JSONB,
    "counterparties" JSONB,
    "raw" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaidTransactionDetail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlaidTransactionDetail_userId_transaction_id_key" ON "PlaidTransactionDetail"("userId", "transaction_id");

-- CreateIndex
CREATE INDEX "PlaidTransactionDetail_userId_merchant_entity_id_idx" ON "PlaidTransactionDetail"("userId", "merchant_entity_id");

-- CreateIndex
CREATE INDEX "Transaction_userId_transaction_id_idx" ON "Transaction"("userId", "transaction_id");

-- AddForeignKey
ALTER TABLE "PlaidTransactionDetail" ADD CONSTRAINT "PlaidTransactionDetail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deny-all, no policies: see 20260503120000_enable_rls_lockdown.
ALTER TABLE "PlaidTransactionDetail" ENABLE ROW LEVEL SECURITY;
