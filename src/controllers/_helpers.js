const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const makeCrud = (modelName, {
  createFields = [],
  required = [],
  defaultOrder = { createdAt: "desc" },
  include,
  transformCreate,
} = {}) => {
  const model = () => prisma[modelName];

  const list = async (req, res) => {
    try {
      const rows = await model().findMany({
        ...(include ? { include } : {}),
        orderBy: defaultOrder,
      });
      return res.status(200).json(formatResponse(200, `${modelName} list`, rows));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  };

  const create = async (req, res) => {
    try {
      for (const field of required) {
        if (req.body[field] === undefined || req.body[field] === null || req.body[field] === "") {
          return res.status(400).json(formatResponse(400, `${field} is required`));
        }
      }
      let data = {};
      for (const field of createFields) {
        if (req.body[field] !== undefined) data[field] = req.body[field];
      }
      if (transformCreate) data = transformCreate(data, req);
      const row = await model().create({ data });
      return res.status(201).json(formatResponse(201, `${modelName} created`, row));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  };

  const update = async (req, res) => {
    try {
      const existing = await model().findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json(formatResponse(404, "Not found"));
      const data = {};
      for (const field of createFields) {
        if (req.body[field] !== undefined) data[field] = req.body[field];
      }
      const row = await model().update({ where: { id: req.params.id }, data });
      return res.status(200).json(formatResponse(200, `${modelName} updated`, row));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  };

  const remove = async (req, res) => {
    try {
      const existing = await model().findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json(formatResponse(404, "Not found"));
      await model().delete({ where: { id: req.params.id } });
      return res.status(200).json(formatResponse(200, `${modelName} deleted`));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  };

  return { list, create, update, remove, formatResponse };
};

module.exports = { formatResponse, makeCrud, prisma };
