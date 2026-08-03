const prisma = require("../config/prisma");

/**
 * permissions may be string names or Permission ids — stored as JSON string array of names.
 */
const resolvePermissionNames = async (permissions = []) => {
  if (!Array.isArray(permissions) || permissions.length === 0) return [];
  const names = [];
  for (const p of permissions) {
    if (typeof p === "string" && !p.match(/^[a-z0-9]{20,}$/i)) {
      names.push(p);
      continue;
    }
    const found = await prisma.permission.findFirst({
      where: { OR: [{ id: String(p) }, { name: String(p) }] },
    });
    if (found) names.push(found.name);
    else names.push(String(p));
  }
  return [...new Set(names)];
};

const createRole = async (name, permissions = [], description = null) => {
  const permissionNames = await resolvePermissionNames(permissions);
  return prisma.role.create({
    data: {
      name,
      description,
      permissions: permissionNames,
    },
  });
};

const assignRoleToUser = async (userId, roleId) => {
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new Error("Role not found");
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("User not found");
  return prisma.user.update({
    where: { id: userId },
    data: { role: role.name },
    select: { id: true, email: true, role: true, firstName: true, lastName: true },
  });
};

const getRoles = async () => {
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });
  return roles.map((r) => ({
    ...r,
    permissionList: Array.isArray(r.permissions) ? r.permissions : [],
  }));
};

const updateRole = async (id, { name, description, permissions }) => {
  const data = {};
  if (name !== undefined) data.name = name;
  if (description !== undefined) data.description = description;
  if (permissions !== undefined) data.permissions = await resolvePermissionNames(permissions);
  return prisma.role.update({ where: { id }, data });
};

module.exports = {
  createRole,
  assignRoleToUser,
  getRoles,
  updateRole,
};
