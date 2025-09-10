const express = require("express");
const router = express.Router();
const {
	createCustomer,
	listCustomers,
	getCustomerById,
	updateCustomer,
	deleteCustomer,
	getCustomerStats,
} = require("../controllers/customerController");

router.get("/stats", getCustomerStats);
router.get("/", listCustomers);
router.post("/", createCustomer);
router.get("/:id", getCustomerById);
router.put("/:id", updateCustomer);
router.delete("/:id", deleteCustomer);

module.exports = router;


