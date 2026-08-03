require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const p = new PrismaClient();

(async () => {
  const u = await p.user.findFirst({
    where: {
      OR: [
        { email: "demo@gmail.com" },
        { email: { contains: "demo", mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      failedLoginAttempts: true,
      lockedUntil: true,
      password: true,
      createdAt: true,
    },
  });
  console.log("demo user:", u ? { ...u, password: u.password?.slice(0, 20) + "..." } : null);

  if (u) {
    const checks = ["demo", "password", "Demo", "Demo@123", "admin"];
    for (const pwd of checks) {
      try {
        const ok = await bcrypt.compare(pwd, u.password);
        console.log(`password "${pwd}":`, ok);
      } catch (e) {
        console.log(`password "${pwd}": compare error`, e.message);
      }
    }
    console.log("lockedUntil:", u.lockedUntil, "now:", new Date());
    console.log("failedLoginAttempts:", u.failedLoginAttempts, "isActive:", u.isActive);
  }

  const sample = await p.user.findMany({
    take: 15,
    select: {
      email: true,
      role: true,
      isActive: true,
      lockedUntil: true,
      failedLoginAttempts: true,
    },
    orderBy: { createdAt: "desc" },
  });
  console.log("users sample:", sample);
  console.log("total users:", await p.user.count());
  await p.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await p.$disconnect();
  process.exit(1);
});
