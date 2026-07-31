// controllers/auth.controller.js
const {
	register,
	login,
	verifyEmailToken,
	generateOtp,
	verifyOtp,
	generateAccessToken,
	requestPasswordReset,
	requestPasswordResetOTP,
	resetPassword,
	updateUserDetails,
} = require("../services/authService");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const { sendEmail, sendSimpleOTPEmail } = require("../services/emailService");
const { MAX_LOGIN_ATTEMPTS, LOCK_MS } = require("../constants/authConstants");

// Consistent API response envelope with numeric codes
const formatResponse = (statusCode, message, data = null) => ({
	status: { returnCode: statusCode, returnMessage: message },
	...(data !== null ? { data } : {})
});

/** In-memory lockout for unknown identifiers (process-local) */
const unknownLoginAttempts = new Map();

const getRetryAfterSeconds = (lockedUntil) =>
	Math.max(0, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 1000));

const lockoutPayload = (lockedUntil, message) => ({
	...formatResponse(429, message),
	lockedUntil: new Date(lockedUntil).toISOString(),
	retryAfterSeconds: getRetryAfterSeconds(lockedUntil),
});

const recordUnknownFailure = (key) => {
	const now = Date.now();
	const entry = unknownLoginAttempts.get(key) || { attempts: 0, lockedUntil: null };
	if (entry.lockedUntil && entry.lockedUntil > now) {
		return { locked: true, lockedUntil: entry.lockedUntil };
	}
	if (entry.lockedUntil && entry.lockedUntil <= now) {
		entry.attempts = 0;
		entry.lockedUntil = null;
	}
	entry.attempts += 1;
	if (entry.attempts >= MAX_LOGIN_ATTEMPTS) {
		entry.lockedUntil = now + LOCK_MS;
		entry.attempts = 0;
		unknownLoginAttempts.set(key, entry);
		return { locked: true, lockedUntil: entry.lockedUntil, justLocked: true };
	}
	unknownLoginAttempts.set(key, entry);
	return {
		locked: false,
		attemptsRemaining: MAX_LOGIN_ATTEMPTS - entry.attempts,
	};
};

// USER REGISTRATION
const registerUser = async (req, res) => {
	try {
		const { email, password, firstName, lastName, phone, role = 'user' } = req.body;
		
		// Validate required fields
		if (!email || !password || !firstName) {
			return res.status(400).json(formatResponse(400, "Email, password, and firstName are required"));
		}

		// Check if user already exists
		const existingUser = await prisma.user.findFirst({
			where: { 
				OR: [
					{ email },
					...(phone ? [{ phone }] : [])
				]
			}
		});

		if (existingUser) {
			return res.status(409).json(formatResponse(409, "User already exists"));
		}

		// Hash password
		const hashedPassword = await bcrypt.hash(password, 10);

		// Create new user
		const user = await prisma.user.create({
			data: {
				email,
				password: hashedPassword,
				firstName,
				lastName: lastName || null,
				phone: phone || null,
				role: role,
				isActive: true
			}
		});

		// Prepare safe user data
		const safeUser = {
			id: user.id,
			firstName: user.firstName,
			lastName: user.lastName,
			name: [user.firstName, user.lastName].filter(Boolean).join(" "),
			email: user.email,
			phone: user.phone,
			role: user.role,
			isActive: user.isActive,
			createdAt: user.createdAt
		};

		return res.status(201).json(formatResponse(201, "User registered successfully", { user: safeUser }));
	} catch (error) {
		console.error("Registration error:", error);
		return res.status(400).json(formatResponse(400, error.message));
	}
};

// EMAIL VERIFICATION (OTP)
const verifyEmail = async (req, res) => {
	try {
		const { token } = req.body;
		if (!token) {
			return res.status(400).json(formatResponse(400, "Token is required"));
		}
		const user = await verifyEmailToken(token);
		return res.status(200).json(formatResponse(200, "Email verified successfully", { user }));
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

// LOGIN (email/phone + password)
const loginUser = async (req, res) => {
	try {
		const { email, identifier, password } = req.body;
		const loginIdentifier = email || identifier;
		if (!loginIdentifier || !password) {
			return res.status(400).json(formatResponse(400, "Email/identifier and password are required"));
		}

		const normalizedKey = String(loginIdentifier).trim().toLowerCase();

		// First find user in database
		const user = await prisma.user.findFirst({
			where: { OR: [{ email: loginIdentifier }, { phone: loginIdentifier }] }
		});

		if (!user) {
			const unknownState = unknownLoginAttempts.get(normalizedKey);
			if (unknownState?.lockedUntil && unknownState.lockedUntil > Date.now()) {
				const mins = Math.ceil(getRetryAfterSeconds(unknownState.lockedUntil) / 60);
				return res.status(429).json(
					lockoutPayload(
						unknownState.lockedUntil,
						`Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`
					)
				);
			}
			const result = recordUnknownFailure(normalizedKey);
			if (result.locked) {
				const mins = Math.ceil(getRetryAfterSeconds(result.lockedUntil) / 60);
				return res.status(429).json(
					lockoutPayload(
						result.lockedUntil,
						`Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`
					)
				);
			}
			return res.status(401).json({
				...formatResponse(401, "Invalid credentials"),
				attemptsRemaining: result.attemptsRemaining,
			});
		}

		// Active lockout
		if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
			const mins = Math.ceil(getRetryAfterSeconds(user.lockedUntil) / 60);
			return res.status(429).json(
				lockoutPayload(
					user.lockedUntil,
					`Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`
				)
			);
		}

		// Clear expired lock
		if (user.lockedUntil && new Date(user.lockedUntil) <= new Date()) {
			await prisma.user.update({
				where: { id: user.id },
				data: { lockedUntil: null, failedLoginAttempts: 0 },
			});
			user.failedLoginAttempts = 0;
			user.lockedUntil = null;
		}

		// Verify password
		const match = await bcrypt.compare(password, user.password);
		if (!match) {
			const nextAttempts = (user.failedLoginAttempts || 0) + 1;
			if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
				const lockedUntil = new Date(Date.now() + LOCK_MS);
				await prisma.user.update({
					where: { id: user.id },
					data: { failedLoginAttempts: 0, lockedUntil },
				});
				const mins = Math.ceil(LOCK_MS / 60000);
				return res.status(429).json(
					lockoutPayload(
						lockedUntil,
						`Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`
					)
				);
			}
			await prisma.user.update({
				where: { id: user.id },
				data: { failedLoginAttempts: nextAttempts },
			});
			return res.status(401).json({
				...formatResponse(401, "Invalid credentials"),
				attemptsRemaining: MAX_LOGIN_ATTEMPTS - nextAttempts,
			});
		}

		// Check if account is active
		if (user.isActive === false) {
			return res.status(403).json(formatResponse(403, "Account is deactivated"));
		}

		// Successful login: clear lockout counters
		unknownLoginAttempts.delete(normalizedKey);
		await prisma.user.update({
			where: { id: user.id },
			data: {
				lastLogin: new Date(),
				failedLoginAttempts: 0,
				lockedUntil: null,
			},
		});

		// Create a login log entry
		try {
			await prisma.log.create({
				data: {
					userId: user.id,
					action: "LOGIN",
					status: "SUCCESS",
					description: "User logged in successfully",
				},
			});
		} catch (logError) {
			console.error("Failed to create login log:", logError);
		}

		const accessToken = jwt.sign(
			{ id: user.id, role: user.role },
			process.env.JWT_SECRET,
			{ expiresIn: "1d" }
		);

		const refreshToken = jwt.sign(
			{ id: user.id, email: user.email },
			process.env.JWT_REFRESH_SECRET,
			{ expiresIn: "7d" }
		);

		// Expose tokens via headers and body
		res.set("Authorization", `Bearer ${accessToken}`);
		res.set("X-Access-Token", accessToken);
		res.set("Access-Control-Expose-Headers", "Authorization, X-Access-Token");

		const safeUser = {
			id: user.id,
			firstName: user.firstName,
			lastName: user.lastName,
			name: [user.firstName, user.lastName].filter(Boolean).join(" "),
			email: user.email,
			phone: user.phone,
			role: user.role,
			isActive: user.isActive,
			lastLogin: user.lastLogin,
			createdAt: user.createdAt
		};

		return res.status(200).json({
			...formatResponse(200, "Login successful", { user: safeUser }),
			accessToken,
			refreshToken,
			expiresIn: 3600
		});
	} catch (error) {
		console.error("Login error:", error);
		return res.status(500).json(formatResponse(500, "Internal server error"));
	}
};

// VERIFY LOGIN OTP (if you require OTP flow)
const verifyLoginOtp = async (req, res) => {
	try {
		const { identifier, otp } = req.body;
		if (!identifier || !otp) {
			return res.status(400).json(formatResponse(400, "Identifier and OTP are required"));
		}

		// Find user by identifier (email or phone)
		const user = await prisma.user.findFirst({
			where: { OR: [{ email: identifier }, { phone: identifier }] }
		});

		if (!user) {
			return res.status(400).json(formatResponse(400, "User not found"));
		}

		const { accessToken, refreshToken, roles, permissions, name } = await verifyOtp(user.id, otp);

		res.set("Authorization", `Bearer ${accessToken}`);
		res.set("X-Access-Token", accessToken);
		res.set("Access-Control-Expose-Headers", "Authorization, X-Access-Token");

		return res.status(200).json({
			...formatResponse(200, "OTP verified successfully", {
				user: { id: user.id, name, roles, permissions }
			}),
			accessToken,
			refreshToken,
			expiresIn: 3600
		});
	} catch (error) {
		console.error("Error verifying OTP:", error);
		return res.status(400).json(formatResponse(400, "Invalid or expired OTP"));
	}
};

// REFRESH TOKEN
const refreshToken = async (req, res) => {
	try {
		const { refreshToken: incomingRefresh } = req.body;
		if (!incomingRefresh) {
			return res.status(400).json(formatResponse(400, "Refresh token is required"));
		}

		const decoded = jwt.verify(incomingRefresh, process.env.JWT_REFRESH_SECRET);
		const newAccessToken = await generateAccessToken(decoded.id);

		res.set("Authorization", `Bearer ${newAccessToken}`);
		res.set("X-Access-Token", newAccessToken);
		res.set("Access-Control-Expose-Headers", "Authorization, X-Access-Token");

		return res.status(200).json({
			...formatResponse(200, "Token refreshed successfully", null),
			accessToken: newAccessToken,
			expiresIn: 3600
		});
	} catch (error) {
		console.error("Error refreshing token:", error);
		const message = error.name === "TokenExpiredError"
			? "Refresh token has expired"
			: "Invalid or malformed refresh token";
		return res.status(401).json(formatResponse(401, message));
	}
};

// REQUEST PASSWORD RESET (email or phone)
const handlePasswordResetRequest = async (req, res) => {
	try {
		const { identifier, type, baseUrl } = req.body;
		const cleanedIdentifier = (identifier ?? "").toString().trim();
		if (!identifier) {
			return res.status(400).json(formatResponse(400, "Identifier is required"));
		}

		// Use type if provided, otherwise auto-detect
		const isEmail = type === "email" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedIdentifier);
		const response = isEmail
			? await requestPasswordReset(cleanedIdentifier, baseUrl)
			: await requestPasswordResetOTP(cleanedIdentifier);

		return res.status(200).json(formatResponse(200, "Password reset initiated", response));
	} catch (error) {
		console.error("Password reset request error:", error);
		return res.status(400).json(formatResponse(400, "Invalid username provided"));
	}
};

// RESET PASSWORD USING OTP/TOKEN
const handleResetPassword = async (req, res) => {
	try {
		const { token, identifier, newPassword } = req.body;
		if (!token || !newPassword) {
			return res.status(400).json(formatResponse(400, "Token and newPassword are required"));
		}
		
		// Optional: Validate identifier if provided
		if (identifier) {
			const user = await prisma.user.findFirst({
				where: { OR: [{ email: identifier }, { phone: identifier }] }
			});
			if (!user) {
				return res.status(400).json(formatResponse(400, "User not found"));
			}
		}
		
		const response = await resetPassword(token, newPassword);
		return res.status(200).json(formatResponse(200, "Password reset successful", response));
	} catch (error) {
		return res.status(400).json(formatResponse(400, "Invalid or expired token provided"));
	}
};

// UPDATE USER PROFILE (authenticated)
const handleUpdateUserDetails = async (req, res) => {
	try {
		const userId = req.user.id;
		const updates = { ...req.body };
		delete updates.password;

		const updatedUser = await updateUserDetails(userId, updates);
		return res.status(200).json(formatResponse(200, "User details updated successfully", { user: updatedUser }));
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

module.exports = {
	registerUser,
	loginUser,
	verifyEmail,
	verifyLoginOtp,
	handlePasswordResetRequest,
	handleResetPassword,
	handleUpdateUserDetails,
	refreshToken
};