/**
 * Assign existing Inventory.quantity randomly across active stores
 * into StoreStock, so Stock Levels / POS show per-store stock.
 *
 * - Does NOT change Inventory.quantity (business total stays the same)
 * - Clears existing StoreStock for those products, then redistributes
 * - Products with qty 0 are skipped
 * - Requires at least 1 active store
 *
 * Usage: node scripts/assign-stock-to-stores.js
 * Options:
 *   --keep   Do not clear existing StoreStock; only fill products that have none
 */
require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Split total into `n` non-negative integers that sum to total.
 * Biased so some stores can get 0; at least one store gets stock if total > 0.
 */
function splitAcrossStores(total, storeCount) {
  if (storeCount <= 0) return [];
  if (total <= 0) return Array(storeCount).fill(0);
  if (storeCount === 1) return [total];

  const weights = Array.from({ length: storeCount }, () => Math.random());
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const parts = weights.map((w) => Math.floor((total * w) / weightSum));
  let assigned = parts.reduce((a, b) => a + b, 0);
  let remainder = total - assigned;

  // Give remainder to random stores one unit at a time
  while (remainder > 0) {
    const i = randomInt(0, storeCount - 1);
    parts[i] += 1;
    remainder -= 1;
  }

  // Ensure at least one store has stock
  if (parts.every((p) => p === 0) && total > 0) {
    parts[randomInt(0, storeCount - 1)] = total;
  }

  return parts;
}

async function main() {
  const keepExisting = process.argv.includes("--keep");

  console.log("Assigning existing stock to stores (random)...\n");

  let stores = await prisma.store.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });

  if (stores.length === 0) {
    console.log("No active stores found — creating 2 demo stores...");
    stores = await Promise.all([
      prisma.store.create({
        data: { name: "Main Shop", code: "MAIN", isActive: true, isDefault: true },
      }),
      prisma.store.create({
        data: { name: "Warehouse", code: "WH1", isActive: true, isDefault: false },
      }),
    ]);
  }

  console.log(`Stores (${stores.length}):`);
  stores.forEach((s) => console.log(`  - ${s.name} (${s.id})`));

  const products = await prisma.inventory.findMany({
    where: {
      deletedAt: null,
      isActive: true,
      quantity: { gt: 0 },
    },
    select: { id: true, name: true, quantity: true, sku: true },
    orderBy: { name: "asc" },
  });

  console.log(`\nProducts with qty > 0: ${products.length}`);

  if (products.length === 0) {
    console.log("Nothing to assign.");
    return;
  }

  let created = 0;
  let skipped = 0;
  let cleared = 0;

  for (const product of products) {
    const existing = await prisma.storeStock.findMany({
      where: { inventoryId: product.id },
    });

    if (keepExisting && existing.length > 0) {
      skipped += 1;
      continue;
    }

    if (existing.length > 0) {
      await prisma.storeStock.deleteMany({ where: { inventoryId: product.id } });
      cleared += existing.length;
    }

    const parts = splitAcrossStores(product.quantity, stores.length);
    const rows = [];

    for (let i = 0; i < stores.length; i++) {
      const qty = parts[i];
      if (qty <= 0) continue;
      rows.push({
        inventoryId: product.id,
        storeId: stores[i].id,
        quantity: qty,
      });
    }

    if (rows.length) {
      await prisma.storeStock.createMany({ data: rows });
      created += rows.length;
    }

    await prisma.stockMovement.create({
      data: {
        inventoryId: product.id,
        storeId: null,
        type: "ADJUST",
        quantity: 0,
        notes: `Random assign to stores: ${parts
          .map((q, i) => `${stores[i].name}=${q}`)
          .join(", ")}`,
        reference: "assign-stock-to-stores",
      },
    });

    console.log(
      `  ${product.name}: ${parts.map((q, i) => `${stores[i].name}=${q}`).filter((_, i) => parts[i] > 0).join(", ")}`
    );
  }

  const sample = await prisma.storeStock.findMany({
    take: 15,
    include: {
      inventory: { select: { name: true, quantity: true } },
      store: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  console.log("\nDone.");
  console.log(`  StoreStock rows created: ${created}`);
  console.log(`  StoreStock rows cleared: ${cleared}`);
  console.log(`  Products skipped (--keep): ${skipped}`);
  console.log("\nSample StoreStock:");
  for (const row of sample) {
    console.log(
      `  ${row.store.name} | ${row.inventory.name} | storeQty=${row.quantity} | total=${row.inventory.quantity}`
    );
  }
  console.log("\nRefresh Stock → Stock levels and POS store dropdown.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
