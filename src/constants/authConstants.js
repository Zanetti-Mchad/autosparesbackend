/** Login lockout: 5 failed attempts → 15-minute lock */
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

module.exports = {
	MAX_LOGIN_ATTEMPTS,
	LOCK_MS,
};
