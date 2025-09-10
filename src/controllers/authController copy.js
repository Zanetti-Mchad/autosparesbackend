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
const jwt = require("jsonwebtoken");
const { sendEmail, sendSimpleOTPEmail } = require("../services/emailService");
// const { sendSMS, sendTemplatedSMS } = require("../services/smsService-africastalking");

/**
 * USER REGISTRATION CONTROLLER
 * Handles new user account creation
 * Sends email verification OTP (6-digit code)
 */
const registerUser = async (req, res) => {
	try {
		// Extract user data from request body
		const { email, password, name, phone } = req.body;

		// Validate that all required fields are provided
		if (!email || !password || !name || !phone) {
			return res.status(400).json({ error: "All fields are required" });
		}

		// Call registration service (creates user + sends verification email)
		const user = await register(email, password, name, phone);
		
		// Return success response
		res.status(201).json({ message: "User registered successfully", user });
	} catch (error) {
		// Handle registration errors (duplicate email, etc.)
		res.status(400).json({ error: error.message });
	}
};

/**
 * EMAIL VERIFICATION CONTROLLER
 * Verifies user's email using 6-digit OTP code
 */
const verifyEmail = async (req, res) => {
	try {
		// Extract verification token (6-digit OTP) from request
		const { token } = req.body;

		// Validate token is provided
		if (!token) {
			return res.status(400).json({ error: "Token is required" });
		}

		// Verify the email token and activate user account
		const user = await verifyEmailToken(token);
		
		// Return success response
		res.status(200).json({ message: "Email verified successfully", user });
	} catch (error) {
		// Handle verification errors (invalid/expired token)
		res.status(400).json({ error: error.message });
	}
};

/**
 * USER LOGIN CONTROLLER
 * Handles user authentication without OTP verification
 * Validates credentials and returns tokens directly
 */
const loginUser = async (req, res) => {
	try {
		// Extract login credentials from request
		const { identifier, password } = req.body; // identifier can be email or phone

		// Validate input fields
		if (!identifier || !password) {
			return res.error("400", "Identifier and password are required");
		}

		// Validate user credentials (email/phone + password)
		const user = await login(identifier, password);

		// Generate authentication tokens directly (no OTP required)
		const accessToken = await generateAccessToken(user.id);
		
		// Generate JWT refresh token (7 days expiry)
		const refreshToken = jwt.sign(
			{
				id: user.id,
				email: user.email,
			},
			process.env.JWT_REFRESH_SECRET,
			{ expiresIn: "7d" }
		);

		// Return successful login with tokens
		return res.success("Login successful", {
			accessToken,           // JWT token for API authentication
			refreshToken,          // Token for refreshing access token
			expiresIn: 3600,      // Access token expiry (1 hour)
			user: {               // User profile data
				id: user.id,
				name: user.name,
				email: user.email,
				phone: user.phone,
				emailVerified: user.emailVerified,
				hasAccess: user.hasAccess,
				role: user.role    // Include role information
			}
		});

	} catch (error) {
		console.error("Error during login:", error);
		return res.error("400", error.message);
	}
};

/**
 * OTP VERIFICATION CONTROLLER
 * Verifies OTP code entered by user during login
 * Used when login requires manual OTP verification (production mode)
 */
const verifyLoginOtp = async (req, res) => {
	try {
		// Extract user ID and OTP from request
		const { userId, otp } = req.body;

		// Validate required fields
		if (!userId || !otp) {
			return res.error("400", "User ID and OTP are required");
		}

		// Verify the OTP and generate authentication tokens
		const { accessToken, refreshToken, roles, permissions, name } =
			await verifyOtp(userId, otp);

		// Return successful verification with tokens
		return res.success("OTP verified successfully", {
			accessToken,           // JWT token for API authentication
			refreshToken,          // Token for refreshing access token
			expiresIn: 3600,      // Access token expiry (1 hour)
			user: {               // User data
				id: userId,
				name,
				roles,
				permissions,
			},
		});
	} catch (error) {
		console.error("Error verifying OTP:", error);
		return res.error("400", "Invalid or expired OTP");
	}
};

/**
 * TOKEN REFRESH CONTROLLER
 * Generates new access token using refresh token
 * Used when access token expires
 */
const refreshToken = async (req, res) => {
	try {
		// Extract refresh token from request
		const { refreshToken } = req.body;

		// Validate refresh token is provided
		if (!refreshToken) {
			return res.error("400", "Refresh token is required");
		}

		// Verify the refresh token using JWT
		const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);

		// Generate a new access token for the user
		const newAccessToken = await generateAccessToken(decoded.id);

		// Return new access token
		return res.success("Token refreshed successfully", {
			accessToken: newAccessToken,
			expiresIn: 3600,  // New token expires in 1 hour
		});
	} catch (error) {
		console.error("Error refreshing token:", error);

		// Handle different JWT errors
		const message =
			error.name === "TokenExpiredError"
				? "Refresh token has expired"
				: "Invalid or malformed refresh token";

		return res.error("401", message);
	}
};

/**
 * PASSWORD RESET REQUEST CONTROLLER
 * Handles forgot password requests
 * Supports both email and SMS delivery based on identifier type
 */
const handlePasswordResetRequest = async (req, res) => {
	try {
		// Extract identifier (email or phone) and optional frontend URL
		const { identifier, baseUrl } = req.body;

		let response;

		// Determine if identifier is email or phone number
		const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
		
		if (isEmail) {
			// Send password reset OTP via email (6-digit code)
			response = await requestPasswordReset(identifier, baseUrl);
		} else {
			// Generate password reset OTP for SMS (EgoSMS)
			response = await requestPasswordResetOTP(identifier);
		}

		// Return success message with OTP for frontend
		return res.success(response);
	} catch (error) {
		console.log(error);
		return res.error("400", "Invalid username provided!");
	}
};

/**
 * PASSWORD RESET EXECUTION CONTROLLER
 * Resets user password using OTP token
 * Works for both email OTP and SMS OTP
 */
const handleResetPassword = async (req, res) => {
	try {
		// Extract reset token (6-digit OTP) and new password
		const { token, newPassword } = req.body;
		
		// Execute password reset
		const response = await resetPassword(token, newPassword);
		
		// Return success message
		return res.success(response);
	} catch (error) {
		// Handle invalid or expired tokens
		return res.error("400", "Invalid or expired token provided!");
	}
};

/**
 * USER PROFILE UPDATE CONTROLLER
 * Updates user profile information
 * Requires authentication (JWT token)
 */
const handleUpdateUserDetails = async (req, res) => {
	try {
		// Extract user ID from authenticated request
		const userId = req.user.id; // Set by authentication middleware
		
		// Extract update data from request body
		const updates = req.body;

		// Remove password from updates for security (use separate endpoint for password changes)
		delete req.body?.password;

		// Update user profile in database
		const updatedUser = await updateUserDetails(userId, updates);

		// Return updated user data
		res.status(200).json({
			message: "User details updated successfully",
			user: updatedUser,
		});
	} catch (error) {
		// Handle update errors (duplicate email, etc.)
		res.status(400).json({ error: error.message });
	}
};

// Export all controller functions for use in routes
module.exports = {
	registerUser,              // POST /api/v1/auth/register
	loginUser,                 // POST /api/v1/auth/login
	verifyEmail,               // POST /api/v1/auth/verify-email
	verifyLoginOtp,            // POST /api/v1/auth/verify-otp
	handlePasswordResetRequest, // POST /api/v1/auth/request-password-reset
	handleResetPassword,       // POST /api/v1/auth/reset-password
	handleUpdateUserDetails,   // PUT /api/v1/auth/update-user
	refreshToken,              // POST /api/v1/auth/refresh-token
};
