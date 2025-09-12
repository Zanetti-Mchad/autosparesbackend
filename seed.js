const bcrypt = require("bcrypt");
const prisma = require("./src/config/prisma");

const seed = async () => {
	try {
		console.log("Seeding database...");

		// Create admin user
		const adminEmail = process.env.ADMIN_EMAIL || "mahadnyanzi@gmail.com";
		const existingAdmin = await prisma.user.findUnique({
			where: { email: adminEmail },
		});

		if (!existingAdmin) {
			const adminPassword = process.env.ADMIN_PASSWORD || "password";
			const hashedPassword = await bcrypt.hash(adminPassword, 10);
			await prisma.user.create({
				data: {
					email: adminEmail,
					firstName: "System",
					lastName: "Admin",
					phone: "0701651854",
					password: hashedPassword,
					isActive: true,
					role: "admin"
				},
			});

			console.log("System Admin user created.");
		} else {
			console.log("System Admin already exists.");
		}

		console.log("Seeding completed.");
	} catch (error) {
		console.error("Error seeding database:", error);
		throw error;
	} finally {
		await prisma.$disconnect();
	}
};

if (require.main === module) {
	seed().catch((error) => process.exit(1));
}

module.exports = seed;
