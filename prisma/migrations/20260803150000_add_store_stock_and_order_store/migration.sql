-- AlterTable
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "storeId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "store_stocks" (
    "id" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_stocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "orders_storeId_idx" ON "orders"("storeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "store_stocks_storeId_idx" ON "store_stocks"("storeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "store_stocks_inventoryId_idx" ON "store_stocks"("inventoryId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "store_stocks_inventoryId_storeId_key" ON "store_stocks"("inventoryId", "storeId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "orders" ADD CONSTRAINT "orders_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "store_stocks" ADD CONSTRAINT "store_stocks_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "inventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "store_stocks" ADD CONSTRAINT "store_stocks_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
