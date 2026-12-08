const express = require("express");
const router = express.Router();
const {
  createUser,
  getUsers,
  getUserById,
  editUser,
  deleteUser,
  updateRole,
  changeUserPassword,
  toggleUserStatus,
  updateOwnProfile,
  uploadOwnAvatar,
  removeOwnAvatar,
  uploadUserAvatar,
  removeAdminManagedAvatar,
} = require("../controllers/userController.js");
const allowRoles = require("../middleware/roleMiddleware.js");
const authMiddleware = require("../middleware/authMiddleware.js");
const uploadAvatar = require("../middleware/avatarUploadMiddleware.js");
const { validateIdParam } = require("../utils/inputValidation");

router.param("userId", validateIdParam);

router.patch("/me/profile", authMiddleware, updateOwnProfile);
router.post("/me/avatar", authMiddleware, uploadAvatar, uploadOwnAvatar);
router.delete("/me/avatar", authMiddleware, removeOwnAvatar);
router.post("/", authMiddleware, allowRoles("ADMIN"), createUser);
router.get("/", authMiddleware, allowRoles("ADMIN", "MANAGER"), getUsers);
router.get("/:userId", authMiddleware, allowRoles("ADMIN", "MANAGER"), getUserById);
router.patch("/:userId", authMiddleware, allowRoles("ADMIN"), editUser);
router.delete("/:userId", authMiddleware, allowRoles("ADMIN"), deleteUser);
router.patch("/:userId/role", authMiddleware, allowRoles("ADMIN"), updateRole);
router.patch("/:userId/password", authMiddleware, allowRoles("ADMIN"), changeUserPassword);
router.patch("/:userId/status", authMiddleware, allowRoles("ADMIN"), toggleUserStatus);
router.post("/:userId/avatar", authMiddleware, allowRoles("ADMIN"), uploadAvatar, uploadUserAvatar);
router.delete("/:userId/avatar", authMiddleware, allowRoles("ADMIN"), removeAdminManagedAvatar);

module.exports = router;
