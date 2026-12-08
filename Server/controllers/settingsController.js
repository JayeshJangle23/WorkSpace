const prisma = require("../config/db");
const { logActivity } = require("../utils/activityLogger");
const { validateAllowedKeys } = require("../utils/inputValidation");

const DEFAULT_SETTINGS = [
  {
    key: "task_reminders_enabled",
    value: true,
    description: "Send in-app deadline reminders for assigned tasks.",
  },
  {
    key: "task_reminder_hours",
    value: 24,
    description: "Hours before a task deadline to send a reminder (1-168).",
  },
];

const parseSettingValue = (value) => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("Setting value must be valid JSON");
  }
};

const getSettings = async (_req, res) => {
  try {
    await prisma.systemSetting.createMany({
      data: DEFAULT_SETTINGS,
      skipDuplicates: true,
    });

    const settings = await prisma.systemSetting.findMany({
      orderBy: { key: "asc" },
    });
    return res.status(200).json({ settings });
  } catch (error) {
    console.error("Settings fetch error:", error);
    return res.status(500).json({ message: "Failed to load settings" });
  }
};

const updateSetting = async (req, res) => {
  try {
    const { key } = req.params;
    if (!["task_reminders_enabled", "task_reminder_hours"].includes(key)) {
      return res.status(404).json({ message: "Setting not found" });
    }
    const allowedKeysError = validateAllowedKeys(req.body, ["value"]);
    if (allowedKeysError) {
      return res.status(400).json({ message: allowedKeysError });
    }
    if (req.body?.value === undefined || req.body.value === null) {
      return res.status(400).json({ message: "Setting value is required" });
    }
    let value;
    try {
      value = parseSettingValue(req.body.value);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    if (key === "task_reminders_enabled" && typeof value !== "boolean") {
      return res.status(400).json({ message: "Task reminder setting must be true or false" });
    }
    if (
      key === "task_reminder_hours" &&
      (!Number.isInteger(value) || value < 1 || value > 168)
    ) {
      return res.status(400).json({ message: "Reminder hours must be a whole number from 1 to 168" });
    }

    const existing = await prisma.systemSetting.findUnique({ where: { key } });
    if (!existing) {
      return res.status(404).json({ message: "Setting not found" });
    }

    const setting = await prisma.systemSetting.update({
      where: { key },
      data: { value },
    });

    await logActivity({
      actorId: req.user.id,
      action: "UPDATED_SYSTEM_SETTING",
      entityType: "SystemSetting",
      entityId: setting.id,
      metadata: { key },
    });

    return res.status(200).json({ setting });
  } catch (error) {
    console.error("Settings update error:", error);
    return res.status(500).json({ message: "Failed to update setting" });
  }
};

const getActivityLogs = async (req, res) => {
  try {
    const where = req.user.role === "ADMIN" ? {} : { actorId: req.user.id };
    const logs = await prisma.activityLog.findMany({
      where,
      take: 100,
      orderBy: { createdAt: "desc" },
      include: {
        actor: { select: { id: true, fullName: true } },
      },
    });
    return res.status(200).json({ logs });
  } catch (error) {
    console.error("Activity log fetch error:", error);
    return res.status(500).json({ message: "Failed to load activity logs" });
  }
};

module.exports = {
  getSettings,
  updateSetting,
  getActivityLogs,
  parseSettingValue,
};
