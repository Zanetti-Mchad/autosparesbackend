const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
	status: { returnCode: statusCode, returnMessage: message },
	...(data !== null ? { data } : {}),
});

function pickCustomerPayload(body) {
	return {
		customerType: body.customerType,
		name: body.name ?? null,
		email: body.email ?? null,
		phone: body.phone ?? null,
		location: body.location ?? null,
		notes: body.notes ?? null,
		companyName: body.companyName ?? null,
		contactPerson: body.contactPerson ?? null,
		workEmail: body.workEmail ?? null,
		address: body.address ?? null,
		tin: body.tin ?? null,
	};
}

exports.createCustomer = async (req, res) => {
	try {
		const payload = pickCustomerPayload(req.body);
		if (!payload.customerType) {
			return res.status(400).json(formatResponse(400, "customerType is required"));
		}
		const customer = await prisma.customer.create({ data: payload });
		return res.status(201).json(formatResponse(201, "Customer created", { customer }));
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

exports.listCustomers = async (req, res) => {
	try {
		const { q, type, page = 1, pageSize = 20 } = req.query;
		const take = Math.min(Number(pageSize) || 20, 100);
		const skip = (Math.max(Number(page) || 1, 1) - 1) * take;

		const where = {};
		if (type) where.customerType = type;
		if (q) {
			where.OR = [
				{ name: { contains: q, mode: "insensitive" } },
				{ email: { contains: q, mode: "insensitive" } },
				{ phone: { contains: q, mode: "insensitive" } },
				{ companyName: { contains: q, mode: "insensitive" } },
				{ contactPerson: { contains: q, mode: "insensitive" } },
			];
		}

		const [items, total] = await Promise.all([
			prisma.customer.findMany({ where, skip, take, orderBy: { createdAt: "desc" } }),
			prisma.customer.count({ where }),
		]);

		return res.status(200).json(
			formatResponse(200, "OK", {
				items,
				total,
				page: Number(page) || 1,
				pageSize: take,
			})
		);
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

exports.getCustomerById = async (req, res) => {
	try {
		const { id } = req.params;
		const customer = await prisma.customer.findUnique({ where: { id } });
		if (!customer) return res.status(404).json(formatResponse(404, "Customer not found"));
		return res.status(200).json(formatResponse(200, "OK", { customer }));
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

exports.updateCustomer = async (req, res) => {
	try {
		const { id } = req.params;
		const payload = pickCustomerPayload(req.body);
		const customer = await prisma.customer.update({ where: { id }, data: payload });
		return res.status(200).json(formatResponse(200, "Customer updated", { customer }));
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

exports.deleteCustomer = async (req, res) => {
	try {
		const { id } = req.params;
		await prisma.customer.delete({ where: { id } });
		return res.status(200).json(formatResponse(200, "Customer deleted"));
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};

exports.getCustomerStats = async (_req, res) => {
	try {
		const now = new Date();
		const currentStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
		const previousStart = new Date(currentStart.getTime() - 30 * 24 * 60 * 60 * 1000);

		const [total, current, previous] = await Promise.all([
			prisma.customer.count(),
			prisma.customer.count({ where: { createdAt: { gte: currentStart } } }),
			prisma.customer.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
		]);

		let deltaPct = 0;
		const growthCount = current - previous; // absolute growth requested
		if (previous === 0) {
			// New system or no previous data: report 0% change instead of 100%
			deltaPct = 0;
		} else {
			deltaPct = ((current - previous) / previous) * 100;
		}

		return res.status(200).json(
			formatResponse(200, "OK", {
				total,
				currentWindowDays: 30,
				currentPeriodCount: current,
				previousPeriodCount: previous,
				growthCount,
				deltaPct,
				periods: {
					currentStart: currentStart.toISOString(),
					currentEnd: now.toISOString(),
					previousStart: previousStart.toISOString(),
					previousEnd: currentStart.toISOString(),
				},
			})
		);
	} catch (error) {
		return res.status(400).json(formatResponse(400, error.message));
	}
};


