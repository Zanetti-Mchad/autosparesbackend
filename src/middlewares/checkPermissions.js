const prisma = require("../config/prisma");

/**
 * Allows admins through; otherwise checks Role.permissions JSON
 * or legacy decoded JWT permissions.
 */
const checkPermission = (requiredPermission) => {
  return async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.error("401", "Authentication required");
      }

      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        return res.error("403", "Access denied");
      }

      if (String(user.role).toLowerCase() === "admin") {
        return next();
      }

      const jwtPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
      if (jwtPerms.includes(requiredPermission) || jwtPerms.includes("*")) {
        return next();
      }

      const role = await prisma.role.findUnique({ where: { name: user.role } });
      const rolePerms = Array.isArray(role?.permissions) ? role.permissions : [];
      if (rolePerms.includes(requiredPermission) || rolePerms.includes("*")) {
        return next();
      }

      return res.error("403", "Access denied! Insufficient Permissions");
    } catch (error) {
      console.error(error);
      return res.error("500", "Internal server error");
    }
  };
};

module.exports = checkPermission;
