/**
 * Per-store stock helpers.
 * Inventory.quantity = business-wide total.
 * StoreStock.quantity = qty held at a specific store.
 */

async function getStoreQty(tx, inventoryId, storeId) {
  if (!storeId) return 0;
  const row = await tx.storeStock.findUnique({
    where: {
      inventoryId_storeId: { inventoryId, storeId },
    },
  });
  return row?.quantity ?? 0;
}

async function adjustStoreStock(tx, { inventoryId, storeId, delta, productName }) {
  if (!storeId) return null;
  const qtyDelta = parseInt(delta, 10);
  if (!qtyDelta) return null;

  const existing = await tx.storeStock.findUnique({
    where: {
      inventoryId_storeId: { inventoryId, storeId },
    },
  });

  const current = existing?.quantity ?? 0;
  const next = current + qtyDelta;
  if (next < 0) {
    const label = productName || inventoryId;
    throw new Error(
      `Insufficient stock at selected store for ${label}. Available: ${current}`
    );
  }

  if (existing) {
    return tx.storeStock.update({
      where: { id: existing.id },
      data: { quantity: next },
    });
  }

  return tx.storeStock.create({
    data: {
      inventoryId,
      storeId,
      quantity: next,
    },
  });
}

async function setStoreStock(tx, { inventoryId, storeId, quantity }) {
  if (!storeId) return null;
  const qty = parseInt(quantity, 10);
  if (Number.isNaN(qty) || qty < 0) {
    throw new Error("Store quantity must be a non-negative number");
  }

  return tx.storeStock.upsert({
    where: {
      inventoryId_storeId: { inventoryId, storeId },
    },
    create: { inventoryId, storeId, quantity: qty },
    update: { quantity: qty },
  });
}

module.exports = {
  getStoreQty,
  adjustStoreStock,
  setStoreStock,
};
