const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

(async () => {
	try {
		const email = process.env.EMAIL || "mahadnyanzi@gmail.com";
		const newPassword = process.env.NEW_PASS || "password";
		const hashed = await bcrypt.hash(newPassword, 10);
		const user = await prisma.user.update({
			where: { email },
			data: { password: hashed, isActive: true },
		});
		console.log("Updated password for:", user.email);
	} catch (err) {
		console.error("Failed to update password:", err.message);
		process.exit(1);
	} finally {
		await prisma.$disconnect();
	}
})();
