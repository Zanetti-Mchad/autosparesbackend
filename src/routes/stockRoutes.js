const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  stockLevels,
  listMovements,
  addStock,
  listRestocks,
  updateRestock,
  deleteRestock,
  listTransfers,
  createTransfer,
  listReconciliations,
  createReconciliation,
  listSpoilt,
  createSpoilt,
} = require("../controllers/stockController");

const router = express.Router();

router.get("/levels", authenticate, stockLevels);
router.get("/movements", authenticate, listMovements);
router.post("/add", authenticate, addStock);
router.get("/restocks", authenticate, listRestocks);
router.put("/restocks/:id", authenticate, updateRestock);
router.delete("/restocks/:id", authenticate, deleteRestock);
router.get("/transfers", authenticate, listTransfers);
router.post("/transfers", authenticate, createTransfer);
router.get("/reconciliations", authenticate, listReconciliations);
router.post("/reconciliations", authenticate, createReconciliation);
router.get("/spoilt", authenticate, listSpoilt);
router.post("/spoilt", authenticate, createSpoilt);

module.exports = router;
