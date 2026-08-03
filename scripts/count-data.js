require("dotenv").config();
const prisma = require("./src/config/prisma");

(async () => {
  const models = [
    "user", "customer", "inventory", "category", "supplier", "order", "payment",
    "expense", "quote", "purchase", "store", "paymentMethod", "brand", "productUnit",
    "service", "serviceCategory", "cashTransaction", "moneyTransfer", "stockMovement",
    "spoiltStock", "stockTransfer", "stockReconciliation", "taxRate", "expenseCategory",
    "customerDeposit", "customerRefund", "customerMessage", "salesReturn", "invoice",
    "role", "permission", "priceChange",
  ];
  const counts = {};
  for (const m of models) {
    try {
      counts[m] = await prisma[m].count();
    } catch (e) {
      counts[m] = "err";
    }
  }
  console.log(JSON.stringify(counts, null, 2));
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
