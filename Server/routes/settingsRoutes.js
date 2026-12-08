const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");
const {
  getSettings,
  updateSetting,
  getActivityLogs,
} = require("../controllers/settingsController");

router.get("/", authMiddleware, allowRoles("ADMIN"), getSettings);
router.patch("/:key", authMiddleware, allowRoles("ADMIN"), updateSetting);
router.get("/activity-logs", authMiddleware, getActivityLogs);

module.exports = router;
