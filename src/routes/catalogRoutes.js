const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  stores,
  brands,
  productUnits,
  paymentMethods,
  taxRates,
  expenseCategories,
  serviceCategories,
  services,
  listPriceChanges,
  createPriceChange,
} = require("../controllers/catalogController");

const router = express.Router();

const mountCrud = (path, crud) => {
  router.get(`/${path}`, authenticate, crud.list);
  router.post(`/${path}`, authenticate, crud.create);
  router.put(`/${path}/:id`, authenticate, crud.update);
  router.delete(`/${path}/:id`, authenticate, crud.remove);
};

mountCrud("stores", stores);
mountCrud("brands", brands);
mountCrud("units", productUnits);
mountCrud("payment-methods", paymentMethods);
mountCrud("tax-rates", taxRates);
mountCrud("expense-categories", expenseCategories);
mountCrud("service-categories", serviceCategories);
mountCrud("services", services);

router.get("/price-changes", authenticate, listPriceChanges);
router.post("/price-changes", authenticate, createPriceChange);

module.exports = router;
