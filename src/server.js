const express = require("express");
const morgan = require("morgan");
const dotenv = require("dotenv");
const authRoutes = require("./routes/authRoutes");
const roleRoutes = require("./routes/roleRoutes");
const permissionRoutes = require("./routes/permissionRoutes");
const intergrationRoutes = require("./routes/intergrationRoutes");
const inventoryRoutes = require("./routes/inventoryRoutes");
const logsRoutes = require('./routes/logsRoutes');
const logoutRoutes = require('./routes/logoutRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const customerRoutes = require('./routes/customerRoutes');
const responseFormatter = require("./middlewares/responseFormatter");
const ordersRoutes = require('./routes/ordersRoutes');
const quotationRoutes = require('./routes/quotation Routes');
const suppliersRoutes = require('./routes/suppliersRoutes');
const purchasesRoutes = require('./routes/purchasesRoutes');
const expensesRoutes = require('./routes/expensesRoutes');
const reportsRoutes = require('./routes/reportsRoutes');
const productionRoutes = require('./routes/productionRoutes');
const deliveriesRoutes = require('./routes/deliveriesRoutes');
const catalogRoutes = require('./routes/catalogRoutes');
const cashRoutes = require('./routes/cashRoutes');
const stockRoutes = require('./routes/stockRoutes');
const crmExtrasRoutes = require('./routes/crmExtrasRoutes');
const salesExtrasRoutes = require('./routes/salesExtrasRoutes');

dotenv.config();
const app = express();
app.use(morgan("dev"));
app.use(responseFormatter);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error details:', err);
  res.status(500).json({ status: { returnCode: 500, returnMessage: err.message || 'Internal server error' } });
});

app.use(function (req, res, next) {
	res.header("Access-Control-Allow-Origin", "*");
	res.header("Access-Control-Allow-Methods", "*");
	res.header(
		"Access-Control-Allow-Headers",
		"Origin, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, X-Response-Time, X-PINGOTHER, X-CSRF-Token,Authorization"
	);
	next();
});

app.use(express.json());
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/roles", roleRoutes);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/permissions", permissionRoutes);
app.use("/api/v1/integration", intergrationRoutes);
app.use("/api/v1/inventory", inventoryRoutes);
app.use('/api/v1/orders', ordersRoutes);
app.use('/api/v1/logs', logsRoutes);
app.use('/api/v1/logout', logoutRoutes);
app.use('/api/v1/customers', customerRoutes);
app.use('/api/v1/quotes', quotationRoutes);
app.use('/api/v1/suppliers', suppliersRoutes);
app.use('/api/v1/purchases', purchasesRoutes);
app.use('/api/v1/expenses', expensesRoutes);
app.use('/api/v1/reports', reportsRoutes);
app.use('/api/v1/production', productionRoutes);
app.use('/api/v1/deliveries', deliveriesRoutes);
app.use('/api/v1/catalog', catalogRoutes);
app.use('/api/v1/cash', cashRoutes);
app.use('/api/v1/stock', stockRoutes);
app.use('/api/v1/crm', crmExtrasRoutes);
app.use('/api/v1/sales', salesExtrasRoutes);
if (require.main === module) {
	const PORT = process.env.PORT || 4210;
	app.listen(PORT, () => {
		console.log(`Server running on port ${PORT}`);
	});
}

module.exports = app;
