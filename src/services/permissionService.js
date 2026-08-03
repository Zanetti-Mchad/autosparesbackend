const prisma = require("../config/prisma");

const createPermission = async (name, description) => {
  const existingPermission = await prisma.permission.findUnique({ where: { name } });
  if (existingPermission) {
    throw new Error("Permission name must be unique");
  }
  return prisma.permission.create({
    data: { name, description: description || null },
  });
};

const getAllPermissions = async () => prisma.permission.findMany({ orderBy: { name: "asc" } });

const updatePermission = async (id, updates) =>
  prisma.permission.update({
    where: { id },
    data: {
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.description !== undefined ? { description: updates.description } : {}),
    },
  });

const deletePermission = async (id) => prisma.permission.delete({ where: { id } });

module.exports = {
  createPermission,
  getAllPermissions,
  updatePermission,
  deletePermission,
};
