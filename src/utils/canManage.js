const prisma = require("../config/prisma");

/**
 * Admin or record creator may manage the row.
 * @param {{ id?: string }} reqUser
 * @param {string | null | undefined} createdById
 */
async function canManageByCreatorOrAdmin(reqUser, createdById) {
  if (!reqUser?.id) return false;
  if (createdById && createdById === reqUser.id) return true;
  const actor = await prisma.user.findUnique({
    where: { id: reqUser.id },
    select: { role: true },
  });
  return String(actor?.role || "").toLowerCase() === "admin";
}

module.exports = { canManageByCreatorOrAdmin };
