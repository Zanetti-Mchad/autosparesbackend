require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const p = new PrismaClient();

(async () => {
  const email = "demo@gmail.com";
  const newPassword = "demo";
  const hashed = await bcrypt.hash(newPassword, 10);

  const user = await p.user.update({
    where: { email },
    data: {
      password: hashed,
      failedLoginAttempts: 0,
      lockedUntil: null,
      isActive: true,
    },
    select: { id: true, email: true, role: true, isActive: true, failedLoginAttempts: true },
  });

  const ok = await bcrypt.compare(newPassword, hashed);
  console.log("Updated:", user);
  console.log("Password verify demo:", ok);
  await p.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await p.$disconnect();
  process.exit(1);
});
