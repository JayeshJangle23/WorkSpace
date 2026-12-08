const crypto = require("crypto");
const prisma = require("../config/db");
const { redis, cacheDel, isRedisReady } = require("../config/redis");
const { createLocalJobLock } = require("../utils/localJobLock");
const {
  getTaskReminderRecipients,
  makeTaskReminderKey,
} = require("../utils/taskReminderHelpers");

const REMINDER_INTERVAL_MS = 15 * 60 * 1000;
const LOCK_KEY = "job:task-reminders";
const LOCK_TTL_SECONDS = 30 * 60;
const RELEASE_LOCK_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
const runWithLocalLock = createLocalJobLock();

const runTaskReminderCheck = async (io) => {
  const lockToken = crypto.randomUUID();
  let usingRedisLock = false;
  if (isRedisReady()) {
    try {
      const lockAcquired = await redis.set(
        LOCK_KEY,
        lockToken,
        "EX",
        LOCK_TTL_SECONDS,
        "NX",
      );
      if (lockAcquired !== "OK") return 0;
      usingRedisLock = true;
    } catch (error) {
      console.warn("Redis reminder lock unavailable; using a local lock:", error.message);
    }
  }

  const run = async () => {
    const settings = await prisma.systemSetting.findMany({
      where: { key: { in: ["task_reminders_enabled", "task_reminder_hours"] } },
      select: { key: true, value: true },
    });
    const settingValues = Object.fromEntries(
      settings.map((setting) => [setting.key, setting.value]),
    );
    if (settingValues.task_reminders_enabled === false) return 0;

    const reminderHours = Number(settingValues.task_reminder_hours ?? 24);
    const now = new Date();
    const reminderLimit = new Date(now.getTime() + reminderHours * 60 * 60 * 1000);
    const tasks = await prisma.task.findMany({
      where: {
        dueDate: { lte: reminderLimit },
        status: { not: "COMPLETED" },
        assignments: { some: {} },
      },
      include: {
        team: { select: { managerId: true } },
        assignments: { select: { userId: true } },
      },
    });

    let createdCount = 0;
    for (const task of tasks) {
      const type = task.dueDate < now ? "TASK_OVERDUE" : "TASK_DUE_SOON";
      const title = type === "TASK_OVERDUE" ? "Task is overdue" : "Task due soon";
      const body =
        type === "TASK_OVERDUE"
          ? `"${task.title}" is past its due date`
          : `"${task.title}" is due within ${reminderHours} hours`;

      for (const userId of getTaskReminderRecipients(task)) {
        const dedupeKey = makeTaskReminderKey({
          taskId: task.id,
          userId,
          type,
          dueDate: task.dueDate,
        });

        const inserted = await prisma.notification.createMany({
          data: [{
            userId,
            type,
            title,
            body,
            dedupeKey,
            data: { taskId: task.id, dueDate: task.dueDate.toISOString() },
          }],
          skipDuplicates: true,
        });
        if (inserted.count === 0) continue;

        const notification = await prisma.notification.findUnique({
          where: { dedupeKey },
        });
        if (!notification) {
          throw new Error(`Created reminder ${dedupeKey} could not be loaded`);
        }
        createdCount += 1;
        io?.to(`user:${userId}`).emit("notification:new", notification);
        await cacheDel(
          `notifications:${userId}`,
          `notifications:unread:${userId}`,
        );
      }
    }

    return createdCount;
  };

  if (!usingRedisLock) {
    const result = await runWithLocalLock(run);
    return result.acquired ? result.value : 0;
  }

  try {
    return await run();
  } finally {
    try {
      await redis.eval(RELEASE_LOCK_SCRIPT, 1, LOCK_KEY, lockToken);
    } catch (error) {
      console.error("Failed to release Redis reminder lock:", error);
    }
  }
};

const startTaskReminderJob = (io) => {
  const run = () =>
    runTaskReminderCheck(io).catch((error) => {
      console.error("Task reminder job failed:", error);
    });

  const initialRun = setTimeout(run, 10 * 1000);
  const interval = setInterval(run, REMINDER_INTERVAL_MS);
  initialRun.unref();
  interval.unref();
  return () => {
    clearTimeout(initialRun);
    clearInterval(interval);
  };
};

module.exports = { runTaskReminderCheck, startTaskReminderJob };
