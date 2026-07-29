// Avoid destructive DB cleanup for Phase 1 review data
if (process.env.SKIP_DB_CLEANUP === "1") {
	// no-op
} else {
	// Legacy cleanup path (optional file)
	try {
		const cleanupDatabase = require("./tests/utils/cleanup");
		const prisma = require("./src/config/prisma");
		beforeAll(async () => {
			await cleanupDatabase();
			await prisma.$disconnect();
		});
		afterAll(async () => {
			await cleanupDatabase();
			await prisma.$disconnect();
		});
	} catch (_e) {
		// cleanup util missing — skip
	}
}
