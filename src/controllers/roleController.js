const {
	createRole,
	assignRoleToUser,
	getRoles,
	updateRole,
} = require("../services/roleService");

const handleCreateRole = async (req, res) => {
	try {
		const { name, permissions, description } = req.body;
		if (!name) return res.error("400", "Role name is required");
		const role = await createRole(name, permissions || [], description || null);
		res.success("Role created successfully", role);
	} catch (error) {
		res.error("400", error.message || "Failed to create role");
	}
};

const handleUpdateRole = async (req, res) => {
	try {
		const role = await updateRole(req.params.id, req.body);
		res.success("Role updated successfully", role);
	} catch (error) {
		res.error("400", error.message || "Failed to update role");
	}
};

const handleAssignRole = async (req, res) => {
	try {
		const { userId, roleId } = req.body;

		const userRole = await assignRoleToUser(userId, roleId);
		res.status(200).json({ message: "Role assigned successfully", userRole });
	} catch (error) {
		res.status(400).json({ error: error.message });
	}
};

const handleGetRoles = async (req, res) => {
	try {
		const roles = await getRoles();
		res.success("SUCCESS", roles);
	} catch (error) {
		res.error("500", "Internal server error");
	}
};

module.exports = {
	handleCreateRole,
	handleAssignRole,
	handleGetRoles,
	handleUpdateRole,
};
