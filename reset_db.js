const { execSync } = require("child_process");
const mysql = require("mysql2/promise");
const readline = require("readline");
const prisma = require("./src/config/prisma");
const seed = require("./seed");

// Load environment variables
require("dotenv").config();

// ---- CLI flags & helpers ----------------------------------------------------
const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);

const truthyEnv = (val) => {
  if (!val) return false;
  const norm = String(val).toLowerCase().trim();
  return ["1", "true", "yes", "y"].includes(norm);
};

if (hasFlag("--help") || hasFlag("-h")) {
  console.log(
    [
      "Usage: node reset_db.js [options]",
      "",
      "Options:",
      "  --yes           Skip confirmation prompt (DANGEROUS)",
      "  --migrate       Use Prisma migrations (migrate deploy) instead of db push",
      "  -h, --help      Show this help",
      "",
      "Env overrides:",
      "  RESET_DB_CONFIRM=yes            Skip confirmation",
      "  RESET_DB_USE_MIGRATIONS=true    Use migrations",
    ].join("\n")
  );
  process.exit(0);
}

// Function to parse the DATABASE_URL (robust parsing using URL API)
const parseDatabaseUrl = (url) => {
	if (!url) {
		throw new Error("DATABASE_URL environment variable is not set");
	}

	try {
		const parsed = new URL(url);
		if (parsed.protocol !== "mysql:") {
			throw new Error("Unsupported protocol. Use mysql://");
		}

		const user = decodeURIComponent(parsed.username || "");
		const password = decodeURIComponent(parsed.password || "");
		const host = parsed.hostname;
		const port = parsed.port ? parseInt(parsed.port, 10) : 3306; // default MySQL port
		const database = (parsed.pathname || "").replace(/^\//, "");

		if (!user || !host || !database) {
			throw new Error("Missing user/host/database in DATABASE_URL");
		}

		return { user, password, host, port, database };
	} catch (err) {
		throw new Error(
			"Invalid DATABASE_URL. Examples: mysql://user:pass@localhost:3306/db or mysql://user:pass@localhost/db"
		);
	}
};

// Function to create readline interface for user input
const createReadlineInterface = () => {
	return readline.createInterface({
		input: process.stdin,
		output: process.stdout,
	});
};

// Function to ask for confirmation (respects CLI/env for non-interactive)
const askConfirmation = async (question) => {
	const skipByArg = hasFlag("--yes");
	const skipByEnv = truthyEnv(process.env.RESET_DB_CONFIRM);
	if (skipByArg || skipByEnv) {
		console.log("⚠️  Confirmation skipped via --yes or RESET_DB_CONFIRM env.");
		return "yes";
	}
	return await new Promise((resolve) => {
		const rl = createReadlineInterface();
		rl.question(question, (answer) => {
			rl.close();
			resolve(answer.toLowerCase().trim());
		});
	});
};

// Function to validate environment variables
const validateEnvironment = () => {
	const requiredVars = ["DATABASE_URL"];
	const missingVars = requiredVars.filter(varName => !process.env[varName]);
	
	if (missingVars.length > 0) {
		throw new Error(`Missing required environment variables: ${missingVars.join(", ")}`);
	}
};

// Function to check if database exists
const checkDatabaseExists = async (connection, database) => {
	try {
		const [rows] = await connection.query(`SHOW DATABASES LIKE '${database}'`);
		return rows.length > 0;
	} catch (error) {
		return false;
	}
};

// Function to run Prisma migrations or push
const runPrismaSchema = async (useMigrations = false) => {
	try {
		// Allow override via env RESET_DB_USE_MIGRATIONS
		const useMigrationsFinal = useMigrations || truthyEnv(process.env.RESET_DB_USE_MIGRATIONS) || hasFlag("--migrate");
		if (useMigrationsFinal) {
			console.log("Running Prisma migrations...");
			execSync("npx prisma migrate deploy", { stdio: "inherit" });
		} else {
			console.log("Pushing Prisma schema to the database...");
			execSync("npx prisma db push", { stdio: "inherit" });
		}
		console.log("✅ Prisma schema applied successfully");
	} catch (error) {
		console.error("❌ Error applying Prisma schema:", error.message);
		throw error;
	}
};

// Utilities for Windows-safe prisma generate
const fs = require("fs");
const path = require("path");
const removeDirSafe = (dirPath) => {
	try {
		if (fs.existsSync(dirPath)) {
			fs.rmSync(dirPath, { recursive: true, force: true });
		}
	} catch (_) {}
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Function to generate Prisma client (with retries to avoid EPERM rename issues)
const generatePrismaClient = async () => {
	const prismaCache = path.join(__dirname, "node_modules", ".prisma");
	const prismaClient = path.join(__dirname, "node_modules", "@prisma", "client");

	const attempt = async (idx) => {
		try {
			if (idx > 1) {
				console.log(`Retrying Prisma client generation (attempt ${idx})...`);
			} else {
				console.log("Generating Prisma client...");
			}
			// Pre-clean to avoid EPERM rename issues on Windows
			removeDirSafe(prismaCache);
			removeDirSafe(prismaClient);
			execSync("npx prisma generate", { stdio: "inherit" });
			console.log("✅ Prisma client generated successfully");
			return true;
		} catch (error) {
			const msg = String(error.message || "");
			if (idx < 3 && /EPERM: operation not permitted, rename/i.test(msg)) {
				await sleep(750);
				return attempt(idx + 1);
			}
			console.error("❌ Error generating Prisma client:", error.message);
			throw error;
		}
	};

	return attempt(1);
};

const resetDatabase = async () => {
	let connection = null;
	
	try {
		console.log("🚀 Starting database reset process...\n");

		// Validate environment
		console.log("📋 Validating environment variables...");
		validateEnvironment();
		console.log("✅ Environment variables validated\n");

		// Parse DATABASE_URL
		console.log("🔍 Parsing database configuration...");
		const { user, password, host, port, database } = parseDatabaseUrl(process.env.DATABASE_URL);
		console.log(`✅ Database: ${database}@${host}:${port}\n`);

		// Ask for confirmation
		const confirmation = await askConfirmation(
			`⚠️  WARNING: This will completely DESTROY the database '${database}' and all its data!\n` +
			`Are you sure you want to continue? (yes/no): `
		);

		if (confirmation !== "yes" && confirmation !== "y") {
			console.log("❌ Database reset cancelled by user");
			process.exit(0);
		}

		// Connect to MySQL
		console.log("🔌 Connecting to MySQL database...");
		connection = await mysql.createConnection({
			host,
			user,
			password,
			port,
		});
		console.log("✅ Connected to MySQL successfully\n");

		// Check if database exists
		const dbExists = await checkDatabaseExists(connection, database);
		if (dbExists) {
			console.log(`🗑️  Dropping existing database: ${database}...`);
			await connection.query(`DROP DATABASE IF EXISTS \`${database}\``);
			console.log("✅ Database dropped successfully");
		}

		// Create new database
		console.log(`🏗️  Creating new database: ${database}...`);
		await connection.query(`CREATE DATABASE \`${database}\``);
		console.log("✅ Database created successfully\n");

		// Close the connection
		await connection.end();
		connection = null;

		// Generate Prisma client first (unless skipped)
		const skipGen = hasFlag("--skip-generate") || truthyEnv(process.env.RESET_DB_SKIP_GENERATE);
		if (skipGen) {
			console.log("Skipping Prisma client generation (--skip-generate / RESET_DB_SKIP_GENERATE)");
		} else {
			await generatePrismaClient();
		}

		// Apply Prisma schema
		await runPrismaSchema();

		// Seed the database
		console.log("🌱 Seeding the database...");
		await seed();
		console.log("✅ Database seeded successfully\n");

		console.log("🎉 Database reset completed successfully!");
		console.log("📊 Summary:");
		console.log(`   - Database: ${database}`);
		console.log(`   - Host: ${host}:${port}`);
		console.log(`   - Schema: Applied via Prisma`);
		console.log(`   - Data: Seeded with initial data`);
		
		process.exit(0);
	} catch (error) {
		console.error("\n❌ Error resetting the database:");
		console.error(`   ${error.message}`);
		
		if (error.code) {
			console.error(`   Error Code: ${error.code}`);
		}
		
		console.error("\n🔧 Troubleshooting tips:");
		console.error("   1. Check your DATABASE_URL format");
		console.error("   2. Ensure MySQL server is running");
		console.error("   3. Verify database credentials");
		console.error("   4. Check if you have sufficient permissions");
		
		process.exit(1);
	} finally {
		// Cleanup
		if (connection) {
			try {
				await connection.end();
			} catch (error) {
				console.error("Error closing database connection:", error.message);
			}
		}
		
		try {
			await prisma.$disconnect();
		} catch (error) {
			console.error("Error disconnecting Prisma:", error.message);
		}
	}
};

// Handle process termination gracefully
process.on('SIGINT', () => {
	console.log('\n❌ Database reset interrupted by user');
	process.exit(1);
});

process.on('SIGTERM', () => {
	console.log('\n❌ Database reset terminated');
	process.exit(1);
});

// Run the reset function
resetDatabase();
