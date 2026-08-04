require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const count = await prisma.storeStock.count();
  const rows = await prisma.storeStock.findMany({
    take: 5,
    include: {
      store: true,
      inventory: { select: { name: true } },
    },
  });
  console.log("storeStock count:", count);
  console.log(JSON.stringify(rows, null, 2));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
