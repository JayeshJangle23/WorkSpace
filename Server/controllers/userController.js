const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const prisma = require("../config/db");
const { cacheGet, cacheSet, cacheDel, cacheDelPattern, TTL, KEYS } = require("../config/redis");
const { logActivity } = require("../utils/activityLogger");
const {
  validateAvatarUrl,
  saveAvatar,
  removeManagedAvatar,
} = require("../utils/avatarUtils");
const {
  validateAllowedKeys,
  validateEmail,
  validateEnum,
  validatePassword,
  validateString,
} = require("../utils/inputValidation");

const USER_ROLES = ["ADMIN", "MANAGER", "EMPLOYEE"];

const publicUserFields = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  avatarUrl: true,
  isActive: true,
  createdAt: true,
};

const invalidateUserCaches = async (userId) => {
  await cacheDel(KEYS.userSession(userId), KEYS.usersList());
  await cacheDelPattern("dashboard:*");
  await cacheDelPattern("tasks:*");
  await cacheDelPattern("task:*");
  await cacheDelPattern("teams:*");
  await cacheDelPattern("team:*");
};

const updateUserAvatar = async (req, res, userId) => {
  let savedAvatar;
  try {
    const bodyError = validateAllowedKeys(req.body, []);
    if (bodyError) return res.status(400).json({ message: bodyError });
    if (!req.file) {
      return res.status(400).json({ message: "Choose an image to upload" });
    }

    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, avatarUrl: true },
    });
    if (!existingUser) {
      return res.status(404).json({ message: "User not found" });
    }

    savedAvatar = await saveAvatar(req.file);
    const user = await prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: savedAvatar.avatarUrl },
      select: publicUserFields,
    });

    if (existingUser.avatarUrl !== user.avatarUrl) {
      await removeManagedAvatar(existingUser.avatarUrl);
    }
    await invalidateUserCaches(userId);
    await logActivity({
      actorId: req.user.id,
      action: "UPDATED_USER_AVATAR",
      entityType: "User",
      entityId: userId,
    });

    return res.status(200).json({ message: "Avatar uploaded successfully", user });
  } catch (error) {
    if (savedAvatar) await removeManagedAvatar(savedAvatar.avatarUrl);
    console.error("Avatar upload error:", error);
    return res.status(500).json({ message: "Failed to upload avatar" });
  }
};

const deleteUserAvatar = async (req, res, userId) => {
  try {
    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, avatarUrl: true },
    });
    if (!existingUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: null },
      select: publicUserFields,
    });
    await removeManagedAvatar(existingUser.avatarUrl);
    await invalidateUserCaches(userId);
    await logActivity({
      actorId: req.user.id,
      action: "REMOVED_USER_AVATAR",
      entityType: "User",
      entityId: userId,
    });

    return res.status(200).json({ message: "Avatar removed successfully", user });
  } catch (error) {
    console.error("Avatar removal error:", error);
    return res.status(500).json({ message: "Failed to remove avatar" });
  }
};

const createUser = async (req, res) => {
  try {
    const { fullName, email, password, role } = req.body;
    const allowedKeysError = validateAllowedKeys(req.body, [
      "fullName",
      "email",
      "password",
      "role",
      "avatarUrl",
    ]);
    const validationError =
      allowedKeysError ||
      validateString(fullName, "Full name", {
        required: true,
        minLength: 1,
        maxLength: 120,
      }) ||
      validateEmail(email) ||
      validatePassword(password) ||
      validateEnum(role, "Role", USER_ROLES);
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    let avatarUrl;
    try {
      avatarUrl = validateAvatarUrl(req.body.avatarUrl);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    if (!fullName || !email || !password || !role) {
      return res
        .status(400)
        .json({ message: "All fields are required" });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (existingUser) {
      return res.status(409).json({
        message: "Email already exists",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        passwordHash,
        role: role || "EMPLOYEE",
        avatarUrl,
      },
      select: publicUserFields,
    });

    await cacheDel(KEYS.usersList());
    await cacheDelPattern("dashboard:*");

    const token = jwt.sign(
      {
        id: user.id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      }
    );

    return res.status(201).json({
      message: "User registered successfully",
      token,
      user,
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({ message: "Email already exists" });
    }
    return res.status(500).json({
      message: "Registration failed",
      error: error.message,
    });
  }
};

const getUsers = async (req, res) => {
  try {
    const roleFilter = req.query.role || "ALL";
    const roleError =
      validateAllowedKeys(req.query, ["role"]) ||
      validateEnum(roleFilter, "Role filter", ["ALL", ...USER_ROLES]);
    if (roleError) return res.status(400).json({ message: roleError });

    const cacheKey = KEYS.usersList();
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json({
        users: roleFilter === "ALL" ? cached : cached.filter((user) => user.role === roleFilter),
      });
    }

    const users = await prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        avatarUrl: true,
        isActive: true,
        createdAt: true,
      },
    });

    await cacheSet(cacheKey, users, TTL.USERS_LIST);
    return res.status(200).json({
      users: roleFilter === "ALL" ? users : users.filter((user) => user.role === roleFilter),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch users",
      error: error.message,
    });
  }
};

const getUserById = async (req, res) => {
  try {
    const userId = req.params.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        avatarUrl: true,
        isActive: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    return res.status(200).json({ user });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch user",
      error: error.message,
    });
  }
};

const editUser = async (req, res) => {
  try {
    const userId = req.params.userId;
    const { fullName, email, role, avatarUrl } = req.body;
    const allowedKeysError = validateAllowedKeys(req.body, [
      "fullName",
      "email",
      "role",
      "avatarUrl",
    ]);
    const validationError =
      allowedKeysError ||
      (Object.keys(req.body).length === 0 ? "Provide at least one field to update" : null) ||
      (fullName !== undefined &&
        validateString(fullName, "Full name", {
          required: true,
          minLength: 1,
          maxLength: 120,
        })) ||
      (email !== undefined && validateEmail(email)) ||
      (role !== undefined && validateEnum(role, "Role", USER_ROLES));
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    let validatedAvatarUrl;
    try {
      validatedAvatarUrl = validateAvatarUrl(avatarUrl);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!existingUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const data = {};

    if (fullName !== undefined) data.fullName = fullName.trim();
    if (email !== undefined) data.email = email.trim().toLowerCase();
    if (role !== undefined) data.role = role;
    if (avatarUrl !== undefined) data.avatarUrl = validatedAvatarUrl;

    const user = await prisma.user.update({
      where: { id: userId },
      data,
      select: publicUserFields,
    });

    if (
      avatarUrl !== undefined &&
      existingUser.avatarUrl !== user.avatarUrl
    ) {
      await removeManagedAvatar(existingUser.avatarUrl);
    }
    await invalidateUserCaches(userId);

    return res.status(200).json({
      message: "User updated successfully",
      user,
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({ message: "Email already exists" });
    }
    return res.status(500).json({
      message: "Failed to update user",
      error: error.message,
    });
  }
};

const updateOwnProfile = async (req, res) => {
  try {
    const { fullName, avatarUrl } = req.body || {};
    const allowedKeysError = validateAllowedKeys(req.body, ["fullName", "avatarUrl"]);
    if (allowedKeysError) {
      return res.status(400).json({ message: allowedKeysError });
    }
    const data = {};
    if (fullName !== undefined) {
      const error = validateString(fullName, "Name", {
        required: true,
        minLength: 1,
        maxLength: 120,
      });
      if (error) return res.status(400).json({ message: error });
      data.fullName = fullName.trim();
    }

    if (avatarUrl !== undefined) {
      try {
        data.avatarUrl = validateAvatarUrl(avatarUrl);
      } catch (error) {
        return res.status(400).json({ message: error.message });
      }
    }
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ message: "Provide a name or avatar URL to update" });
    }

    const existingUser = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, avatarUrl: true },
    });
    if (!existingUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = await prisma.user.update({
      where: { id: req.user.id },
      data,
      select: publicUserFields,
    });
    if (
      avatarUrl !== undefined &&
      existingUser.avatarUrl !== user.avatarUrl
    ) {
      await removeManagedAvatar(existingUser.avatarUrl);
    }
    await invalidateUserCaches(req.user.id);
    await logActivity({
      actorId: req.user.id,
      action: "UPDATED_OWN_PROFILE",
      entityType: "User",
      entityId: req.user.id,
    });

    return res.status(200).json({ message: "Profile updated successfully", user });
  } catch (error) {
    console.error("Profile update error:", error);
    return res.status(500).json({ message: "Failed to update profile" });
  }
};

const uploadOwnAvatar = (req, res) =>
  updateUserAvatar(req, res, req.user.id);

const removeOwnAvatar = (req, res) =>
  deleteUserAvatar(req, res, req.user.id);

const uploadUserAvatar = (req, res) =>
  updateUserAvatar(req, res, req.params.userId);

const removeAdminManagedAvatar = (req, res) =>
  deleteUserAvatar(req, res, req.params.userId);

const deleteUser = async (req, res) => {
  try {
    const userId = req.params.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    await prisma.user.delete({
      where: { id: userId },
    });
    await removeManagedAvatar(user.avatarUrl);

    await invalidateUserCaches(userId);

    return res.status(200).json({
      message: "User deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to delete user",
      error: error.message,
    });
  }
};

const updateRole = async (req, res) => {
  try {
    const userId = req.params.userId;
    const { role } = req.body;

    const validationError =
      validateAllowedKeys(req.body, ["role"]) ||
      validateEnum(role, "Role", USER_ROLES);
    if (validationError) return res.status(400).json({ message: validationError });

    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!existingUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { role },
    });

    await cacheDel(
      KEYS.userSession(userId),
      KEYS.usersList()
    );
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Role updated successfully",
      user,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to update role",
      error: error.message,
    });
  }
};

const changeUserPassword = async (req, res) => {
  try {
    const { userId } = req.params;
    const { newPassword } = req.body;

    const validationError =
      validateAllowedKeys(req.body, ["newPassword"]) ||
      validatePassword(newPassword);
    if (validationError) return res.status(400).json({ message: validationError });

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    await cacheDel(KEYS.userSession(userId));

    return res.status(200).json({
      message: `Password changed successfully for ${user.fullName}`,
    });
  } catch (error) {
    console.error("Change password error:", error);

    return res.status(500).json({
      message: "Failed to change password",
    });
  }
};

const toggleUserStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    const validationError = validateAllowedKeys(req.body, []);
    if (validationError) return res.status(400).json({ message: validationError });

    const user = await prisma.user.findUnique({ where: { id: userId } });

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: !user.isActive },
      select: { id: true, fullName: true, email: true, role: true, isActive: true },
    });

    await cacheDel(KEYS.userSession(userId), KEYS.usersList());
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: `User ${updated.isActive ? "activated" : "deactivated"} successfully`,
      user: updated,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to toggle user status", error: error.message });
  }
};

module.exports = {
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
};
