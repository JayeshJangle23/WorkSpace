const prisma = require("../config/db");
const { cacheGet, cacheSet, cacheDel, cacheDelPattern, TTL, KEYS } = require("../config/redis");
const { logActivity } = require("../utils/activityLogger");
const { validateTaskStatusChange } = require("../utils/taskStatusValidation");
const {
  validateAllowedKeys,
  validateDate,
  validateDateRange,
  validateEnum,
  validateId,
  validateIdArray,
  isValidAttachmentContent,
  validateString,
} = require("../utils/inputValidation");
const path = require("path");
const fs = require("fs");

const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const TASK_FIELDS = [
  "title",
  "description",
  "startDate",
  "dueDate",
  "teamId",
  "priority",
  "assigneeIds",
];

const validateTaskInput = (body, { partial = false } = {}) => {
  const allowedKeysError = validateAllowedKeys(body, TASK_FIELDS);
  if (allowedKeysError) return allowedKeysError;
  if (partial && Object.keys(body).length === 0) {
    return "Provide at least one field to update";
  }
  if (body.title !== undefined || !partial) {
    const error = validateString(body.title, "Task title", {
      required: true,
      minLength: 1,
      maxLength: 150,
    });
    if (error) return error;
  }
  const descriptionError = validateString(body.description, "Description", {
    maxLength: 5000,
  });
  if (descriptionError) return descriptionError;
  if (body.teamId !== undefined || !partial) {
    const error = validateId(body.teamId, "Team ID");
    if (error) return error;
  }
  if (body.priority !== undefined) {
    const error = validateEnum(body.priority, "Priority", TASK_PRIORITIES);
    if (error) return error;
  }
  if (body.assigneeIds !== undefined) {
    const error = validateIdArray(body.assigneeIds, "Assignees");
    if (error) return error;
  }
  const startDateError = validateDate(body.startDate, "Start date");
  if (startDateError) return startDateError;
  return validateDate(body.dueDate, "Due date");
};

const notifyTaskUsers = async (req, task, userIds, { title, body, data }) => {
  const io = req.app.get("io");
  for (const userId of [...new Set(userIds)].filter((id) => id && id !== req.user.id)) {
    try {
      const notification = await prisma.notification.create({
        data: { userId, type: "TASK_UPDATED", title, body, data },
      });
      io?.to(`user:${userId}`).emit("notification:new", notification);
      await cacheDel(
        KEYS.notificationsUnread(userId),
        KEYS.notifications(userId),
      );
    } catch (error) {
      console.error(`Task notification failed for ${userId}:`, error.message);
    }
  }
};

const getTaskNotificationRecipients = (task) => [
  ...task.assignments.map((assignment) => assignment.userId),
  task.team.managerId,
  task.createdById,
];

const createTask = async (req, res) => {
  try {
    const {
      title,
      description,
      startDate,
      dueDate,
      teamId,
      priority,
      assigneeIds,
    } = req.body;

    const createdById = req.user.id;
    const validationError = validateTaskInput(req.body);
    if (validationError) return res.status(400).json({ message: validationError });
    const dateError = validateDateRange(startDate, dueDate);
    if (dateError) return res.status(400).json({ message: dateError });

    const team = await prisma.team.findUnique({
      where: { id: teamId },
    });

    if (!team) {
      return res.status(404).json({
        message: "Team not found",
      });
    }

    if (assigneeIds && assigneeIds.length > 0) {
      for (const userId of assigneeIds) {
        const member = await prisma.teamMember.findUnique({
          where: { teamId_userId: { teamId, userId } },
        });
        if (!member) {
          return res.status(400).json({
            message: "One or more assignees are not members of this team",
          });
        }
      }
    }

    const task = await prisma.$transaction(async (tx) => {
      const newTask = await tx.task.create({
        data: {
          title: title.trim(),
          description: typeof description === "string" ? description.trim() || null : null,
          createdById,
          teamId,
          priority: priority || "MEDIUM",
          startDate: startDate ? new Date(startDate) : null,
          dueDate: dueDate ? new Date(dueDate) : null,
        },
      });

      if (assigneeIds && assigneeIds.length > 0) {
        await tx.taskAssignment.createMany({
          data: assigneeIds.map((userId) => ({
            taskId: newTask.id,
            userId,
            assignedById: createdById,
          })),
        });
      }

      return newTask;
    });

    const taskWithRelations = await prisma.task.findUnique({
      where: { id: task.id },
      include: {
        team: true,
        createdBy: {
          select: { id: true, fullName: true, email: true, avatarUrl: true },
        },
        assignments: {
          include: {
            user: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
          },
        },
      },
    });

    await logActivity({
      actorId: createdById,
      action: "CREATED_TASK",
      entityType: "Task",
      entityId: task.id,
      metadata: { title, teamId },
    });

    if (assigneeIds && assigneeIds.length > 0) {
      const notifData = assigneeIds.map((userId) => ({
        userId,
        type: "TASK_ASSIGNED",
        title: "New Task Assigned",
        body: `You have been assigned to "${title}"`,
        data: { taskId: task.id, teamId },
      }));

      await prisma.notification.createMany({ data: notifData }).catch((err) => {
        console.error("Notification error:", err.message);
      });

      const io = req.app.get("io");
      if (io) {
        const created = await prisma.notification.findMany({
          where: { taskId: task.id, type: "TASK_ASSIGNED" },
          orderBy: { createdAt: "desc" },
          take: assigneeIds.length,
        }).catch(() => []);

        for (const notif of created) {
          io.to(`user:${notif.userId}`).emit("notification:new", notif);
        }
      }

      await Promise.all(
        assigneeIds.map((userId) =>
          cacheDel(
            KEYS.notificationsUnread(userId),
            KEYS.notifications(userId)
          )
        )
      );
    }

    await cacheDelPattern("tasks:*");
    
    await cacheDelPattern("dashboard:*");

    return res.status(201).json({
      message: "Task created successfully",
      task: taskWithRelations,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Task creation failed",
      error: error.message,
    });
  }
};

const getTasks = async (req, res) => {
  try {
    const { id: userId, role } = req.user;

    const cacheKey = KEYS.tasks(role, userId);
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    let where = {};

    if (role === "EMPLOYEE") {
      where = {
        assignments: { some: { userId } },
      };
    }

    else if (role === "MANAGER") {
      where = {
        team: { managerId: userId },
      };
    }

    const tasks = await prisma.task.findMany({
      where,
      include: {
        team: true,
        createdBy: {
          select: { id: true, fullName: true, email: true, avatarUrl: true },
        },
        assignments: {
          include: {
            user: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const result = { count: tasks.length, tasks };
    await cacheSet(cacheKey, result, TTL.TASKS);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch tasks",
      error: error.message,
    });
  }
};

const getTaskById = async (req, res) => {
  try {
    const taskId = req.params.taskId;

    const cacheKey = KEYS.task(taskId);
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json({ task: cached });
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        team: true,
        createdBy: {
          select: { id: true, fullName: true, email: true, avatarUrl: true },
        },
        assignments: {
          include: {
            user: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
          },
        },
        comments: true,
        attachments: true,
      },
    });

    if (!task) {
      return res.status(404).json({
        message: "Task not found",
      });
    }

    await cacheSet(cacheKey, task, TTL.TASKS);
    return res.status(200).json({ task });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch task",
      error: error.message,
    });
  }
};

const editTask = async (req, res) => {
  try {
    const taskId = req.params.taskId;
    const {
      title,
      description,
      startDate,
      dueDate,
      priority,
      teamId,
      assigneeIds,
    } = req.body;
    const assignedById = req.user?.id;
    const validationError = validateTaskInput(req.body, { partial: true });
    if (validationError) return res.status(400).json({ message: validationError });

    const existingTask = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!existingTask) {
      return res.status(404).json({
        message: "Task not found",
      });
    }

    const dateError = validateDateRange(
      startDate === undefined ? existingTask.startDate?.toISOString() || null : startDate,
      dueDate === undefined ? existingTask.dueDate?.toISOString() || null : dueDate,
    );
    if (dateError) return res.status(400).json({ message: dateError });

    if (teamId) {
      const team = await prisma.team.findUnique({
        where: { id: teamId },
      });
      if (!team) {
        return res.status(404).json({ message: "Team not found" });
      }
    }

    const data = {};
    if (title !== undefined) data.title = title.trim();
    if (description !== undefined) data.description = typeof description === "string" ? description.trim() || null : null;
    if (priority !== undefined) data.priority = priority;
    if (teamId !== undefined) data.teamId = teamId;
    if (startDate !== undefined) {
      data.startDate = startDate ? new Date(startDate) : null;
    }
    if (dueDate !== undefined) {
      data.dueDate = dueDate ? new Date(dueDate) : null;
    }

    await prisma.$transaction(async (tx) => {
      
      if (Object.keys(data).length > 0) {
        await tx.task.update({ where: { id: taskId }, data });
      }

      if (assigneeIds !== undefined) {
        const currentAssignments = await tx.taskAssignment.findMany({
          where: { taskId },
          select: { userId: true },
        });
        const currentIds = currentAssignments.map((a) => a.userId);
        const newIds = assigneeIds.filter((id) => !currentIds.includes(id));
        const removedIds = currentIds.filter(
          (id) => !assigneeIds.includes(id),
        );

        const effectiveTeamId = teamId || existingTask.teamId;
        for (const userId of newIds) {
          const member = await tx.teamMember.findUnique({
            where: {
              teamId_userId: { teamId: effectiveTeamId, userId },
            },
          });
          if (!member) {
            throw new Error(
              "One or more assignees are not members of this team",
            );
          }
        }

        if (newIds.length > 0) {
          await tx.taskAssignment.createMany({
            data: newIds.map((userId) => ({
              taskId,
              userId,
              assignedById,
            })),
          });
        }

        if (removedIds.length > 0) {
          await tx.taskAssignment.deleteMany({
            where: { taskId, userId: { in: removedIds } },
          });
        }
      }
    });

    const updatedTask = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        team: true,
        createdBy: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
        assignments: {
          include: {
            user: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
          },
        },
      },
    });

    await cacheDel(KEYS.task(taskId));
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Task updated successfully",
      task: updatedTask,
    });
  } catch (error) {
    if (error.message === "One or more assignees are not members of this team") {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({
      message: "Task update failed",
      error: error.message,
    });
  }
};

const deleteTask = async (req, res) => {
  try {
    const taskId = req.params.taskId;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    await prisma.task.delete({ where: { id: taskId } });

    await cacheDel(KEYS.task(taskId));
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Task deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to delete task",
      error: error.message,
    });
  }
};

const assignTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { userId } = req.body;
    const assignedById = req.user?.id;

    const validationError =
      validateAllowedKeys(req.body, ["userId"]) || validateId(userId, "User ID");
    if (validationError) return res.status(400).json({ message: validationError });

    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const member = await prisma.teamMember.findUnique({
      where: {
        teamId_userId: { teamId: task.teamId, userId },
      },
    });

    if (!member) {
      return res.status(400).json({
        message: "User is not a member of this team",
      });
    }

    const existingAssignment = await prisma.taskAssignment.findUnique({
      where: { taskId_userId: { taskId, userId } },
    });
    if (existingAssignment) {
      return res.status(409).json({ message: "User is already assigned to this task" });
    }

    const assignment = await prisma.taskAssignment.create({
      data: { taskId, userId, assignedById },
    });

    return res.status(201).json({
      message: "Task assigned successfully",
      assignment,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Task assignment failed",
      error: error.message,
    });
  }
};

const unassignTask = async (req, res) => {
  try {
    const { taskId, userId } = req.params;

    const assignment = await prisma.taskAssignment.findUnique({
      where: { taskId_userId: { taskId, userId } },
    });

    if (!assignment) {
      return res.status(404).json({
        message: "Task assignment not found",
      });
    }

    await prisma.taskAssignment.delete({
      where: { taskId_userId: { taskId, userId } },
    });

    return res.status(200).json({
      message: "User removed from task successfully",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to remove task assignment",
      error: error.message,
    });
  }
};

const updateTaskStatus = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { status, blockerDescription } = req.body || {};
    const allowedKeysError = validateAllowedKeys(req.body, ["status", "blockerDescription"]);
    if (allowedKeysError) return res.status(400).json({ message: allowedKeysError });
    const validationError = validateTaskStatusChange(status, blockerDescription);
    if (validationError) {
      return res.status(400).json({
        message: validationError,
      });
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        team: { select: { managerId: true } },
        assignments: { select: { userId: true } },
      },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const isAdmin = req.user.role === "ADMIN";
    const isTeamManager =
      req.user.role === "MANAGER" && task.team.managerId === req.user.id;
    const isAssigned = task.assignments.some(
      (assignment) => assignment.userId === req.user.id,
    );
    const hasTaskAccess =
      isAdmin ||
      (req.user.role === "MANAGER" ? isTeamManager : isAssigned);
    if (!hasTaskAccess) {
      return res.status(403).json({ message: "You cannot update this task" });
    }

    if (
      req.user.role === "EMPLOYEE" &&
      ["IN_REVIEW", "COMPLETED"].includes(status)
    ) {
      return res.status(403).json({
        message: "Submit the task for review instead of changing it to this status",
      });
    }
    if (task.status === "BLOCKED" && status !== "BLOCKED") {
      return res.status(400).json({
        message: "Record a blocker resolution before changing this task's status",
      });
    }

    const isNewBlock = status === "BLOCKED" && task.status !== "BLOCKED";
    const updatedTask = await prisma.task.update({
      where: { id: taskId },
      data: {
        status,
        ...(status === "BLOCKED"
          ? {
              blockerDescription: blockerDescription.trim(),
              blockerResolution: null,
              blockedAt: isNewBlock ? new Date() : task.blockedAt,
              blockerResolvedAt: null,
            }
          : {}),
        ...(status === "COMPLETED"
          ? { completedAt: new Date() }
          : { completedAt: null }),
        ...(status === "IN_REVIEW"
          ? { reviewStatus: "PENDING" }
          : {}),
      },
    });

    await logActivity({
      actorId: req.user.id,
      action: "UPDATED_TASK_STATUS",
      entityType: "Task",
      entityId: taskId,
      metadata: {
        status,
        ...(status === "BLOCKED" ? { blockerDescription: blockerDescription.trim() } : {}),
      },
    });

    await notifyTaskUsers(
      req,
      task,
      getTaskNotificationRecipients(task),
      {
        title: status === "BLOCKED" ? "Task Blocked" : "Task Status Updated",
        body:
          status === "BLOCKED"
            ? `"${task.title}" is blocked: ${blockerDescription.trim()}`
            : `"${task.title}" is now ${status.replaceAll("_", " ")}`,
        data: { taskId, status },
      },
    );

    await cacheDel(KEYS.task(taskId));
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Task status updated successfully",
      task: updatedTask,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Task status update failed",
      error: error.message,
    });
  }
};

const updateTaskBlocker = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { action, resolution } = req.body || {};
    const allowedKeysError = validateAllowedKeys(req.body, ["action", "resolution"]);
    if (allowedKeysError) return res.status(400).json({ message: allowedKeysError });
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        team: { select: { managerId: true } },
        assignments: { select: { userId: true } },
      },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const isAdmin = req.user.role === "ADMIN";
    const isTeamManager =
      req.user.role === "MANAGER" && task.team.managerId === req.user.id;
    if (action !== "resolve") {
      return res.status(400).json({ message: "Action must be resolve" });
    }
    if (!isAdmin && !isTeamManager) {
      return res.status(403).json({ message: "Only this team's manager or an admin can resolve blockers" });
    }
    if (task.status !== "BLOCKED") {
      return res.status(400).json({ message: "This task is not blocked" });
    }
    if (typeof resolution !== "string" || !resolution.trim()) {
      return res.status(400).json({ message: "Describe how the blocker was resolved" });
    }
    if (resolution.length > 1000 || resolution.trim().length > 1000) {
      return res.status(400).json({ message: "Resolution must be 1000 characters or fewer" });
    }

    const updatedTask = await prisma.task.update({
      where: { id: taskId },
      data: {
        status: "IN_PROGRESS",
        blockerResolution: resolution.trim(),
        blockerResolvedAt: new Date(),
        completedAt: null,
      },
    });
    await logActivity({
      actorId: req.user.id,
      action: "RESOLVED_TASK_BLOCKER",
      entityType: "Task",
      entityId: taskId,
      metadata: { resolution: resolution.trim() },
    });
    await notifyTaskUsers(
      req,
      task,
      getTaskNotificationRecipients(task),
      {
        title: "Task Unblocked",
        body: `"${task.title}" is unblocked and back in progress`,
        data: { taskId, status: "IN_PROGRESS" },
      },
    );
    await cacheDel(KEYS.task(taskId));
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Blocker resolved and task moved back to in progress",
      task: updatedTask,
    });
  } catch (error) {
    console.error("Task blocker resolution error:", error);
    return res.status(500).json({ message: "Failed to resolve task blocker" });
  }
};

const submitTaskForReview = async (req, res) => {
  try {
    const { taskId } = req.params;
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    if (task.status !== "IN_PROGRESS") {
      return res.status(400).json({
        message: "Only in-progress tasks can be submitted for review",
      });
    }

    const assignment = await prisma.taskAssignment.findFirst({
      where: { taskId, userId },
    });

    if (!assignment) {
      return res.status(403).json({
        message: "You are not assigned to this task",
      });
    }

    const updatedTask = await prisma.task.update({
      where: { id: taskId },
      data: { status: "IN_REVIEW" },
    });

    await logActivity({
      actorId: userId,
      action: "SUBMITTED_TASK_FOR_REVIEW",
      entityType: "Task",
      entityId: taskId,
    });

    const team = await prisma.team.findUnique({
      where: { id: task.teamId },
      select: { managerId: true, name: true },
    });

    if (team) {
      const notif = await prisma.notification.create({
        data: {
          userId: team.managerId,
          type: "TASK_UPDATED",
          title: "Task Submitted for Review",
          body: `"${task.title}" is ready for review`,
          data: { taskId, teamId: task.teamId },
        },
      }).catch((err) => {
        console.error("Notification error:", err.message);
        return null;
      });

      const io = req.app.get("io");
      if (io && notif) {
        io.to(`user:${team.managerId}`).emit("notification:new", notif);
      }

      await cacheDel(
        KEYS.notificationsUnread(team.managerId),
        KEYS.notifications(team.managerId)
      );
    }

    await cacheDel(KEYS.task(taskId));
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      success: true,
      message: "Task submitted for review successfully",
      task: updatedTask,
    });
  } catch (error) {
    console.error("Submit task error:", error);

    return res.status(500).json({
      message: "Task submission failed",
      error: error.message,
    });
  }
};

const reviewTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { reviewStatus, reviewNote } = req.body;
    const reviewedById = req.user?.id;

    const allowedReviews = ["APPROVED", "CHANGES_REQUESTED"];

    const inputError =
      validateAllowedKeys(req.body, ["reviewStatus", "reviewNote"]) ||
      validateEnum(reviewStatus, "Review status", allowedReviews) ||
      validateString(reviewNote, "Review note", { maxLength: 2000 });
    if (inputError) {
      return res.status(400).json({
        message: inputError,
        allowedStatuses: allowedReviews,
      });
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    if (task.status !== "IN_REVIEW") {
      return res.status(400).json({
        message: "Only tasks submitted for review can be reviewed",
      });
    }

    const updatedTask = await prisma.task.update({
      where: { id: taskId },
      data: {
        reviewStatus,
        reviewNote: reviewNote?.trim() || null,
        reviewedAt: new Date(),
        reviewedById,
        ...(reviewStatus === "APPROVED"
          ? { status: "COMPLETED", completedAt: new Date() }
          : { status: "IN_PROGRESS", completedAt: null }),
      },
    });

    await logActivity({
      actorId: reviewedById,
      action: "REVIEWED_TASK",
      entityType: "Task",
      entityId: taskId,
      metadata: { reviewStatus, reviewNote: reviewNote?.trim() || null },
    });

    const assignments = await prisma.taskAssignment.findMany({
      where: { taskId },
      select: { userId: true },
    });

    if (assignments.length > 0) {
      const notifData = assignments.map((a) => ({
        userId: a.userId,
        type: "TASK_REVIEWED",
        title: "Task Review Result",
        body:
          reviewStatus === "APPROVED"
            ? `"${task.title}" has been approved`
            : `"${task.title}" needs changes`,
        data: { taskId, reviewStatus },
      }));

      await prisma.notification.createMany({ data: notifData }).catch((err) => {
        console.error("Notification error:", err.message);
      });

      const io = req.app.get("io");
      if (io) {
        const created = await prisma.notification.findMany({
          where: { taskId, type: "TASK_REVIEWED" },
          orderBy: { createdAt: "desc" },
          take: assignments.length,
        }).catch(() => []);

        for (const notif of created) {
          io.to(`user:${notif.userId}`).emit("notification:new", notif);
        }
      }

      await Promise.all(
        assignments.map((a) =>
          cacheDel(
            KEYS.notificationsUnread(a.userId),
            KEYS.notifications(a.userId)
          )
        )
      );
    }

    await cacheDel(KEYS.task(taskId));
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Task reviewed successfully",
      task: updatedTask,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Task review failed",
      error: error.message,
    });
  }
};

const getComments = async (req, res) => {
  try {
    const { taskId } = req.params;

    const cacheKey = KEYS.taskComments(taskId);
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json({ comments: cached });
    }

    const comments = await prisma.taskComment.findMany({
      where: { taskId },
      include: {
        author: {
          select: { id: true, fullName: true, avatarUrl: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    await cacheSet(cacheKey, comments, TTL.TASKS);
    return res.status(200).json({ comments });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to fetch comments", error: error.message });
  }
};

const addComment = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { content } = req.body;
    const authorId = req.user.id;

    const validationError =
      validateAllowedKeys(req.body, ["content"]) ||
      validateString(content, "Comment", {
        required: true,
        minLength: 1,
        maxLength: 5000,
      });
    if (validationError) return res.status(400).json({ message: validationError });

    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const comment = await prisma.taskComment.create({
      data: {
        taskId,
        authorId,
        content: content.trim(),
      },
      include: {
        author: {
          select: { id: true, fullName: true, avatarUrl: true },
        },
      },
    });

    await logActivity({
      actorId: authorId,
      action: "COMMENTED_ON_TASK",
      entityType: "Task",
      entityId: taskId,
      metadata: { commentId: comment.id },
    });

    await cacheDel(KEYS.taskComments(taskId), KEYS.task(taskId));

    return res
      .status(201)
      .json({ message: "Comment added successfully", comment });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to add comment", error: error.message });
  }
};

const deleteComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = req.user.id;

    const comment = await prisma.taskComment.findUnique({
      where: { id: commentId },
    });

    if (!comment) {
      return res.status(404).json({ message: "Comment not found" });
    }

    if (comment.authorId !== userId && req.user.role !== "ADMIN") {
      return res
        .status(403)
        .json({ message: "Not authorized to delete this comment" });
    }

    await prisma.taskComment.delete({ where: { id: commentId } });

    await cacheDel(KEYS.taskComments(comment.taskId), KEYS.task(comment.taskId));

    return res.status(200).json({ message: "Comment deleted successfully" });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to delete comment", error: error.message });
  }
};

const getAttachments = async (req, res) => {
  try {
    const { taskId } = req.params;
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return res.status(404).json({ message: "Task not found" });

    const attachments = await prisma.taskAttachment.findMany({
      where: { taskId },
      include: {
        uploadedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({ attachments });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch attachments", error: error.message });
  }
};

const uploadAttachment = async (req, res) => {
  try {
    const { taskId } = req.params;
    const uploadedById = req.user.id;
    const bodyError = validateAllowedKeys(req.body, []);
    if (bodyError) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ message: bodyError });
    }

    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) {
      
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(404).json({ message: "Task not found" });
    }

    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    const fileName = path.basename(req.file.originalname.replace(/\\/g, "/")).trim();
    if (
      !fileName ||
      fileName.length > 255 ||
      /[\u0000-\u001f\u007f]/.test(fileName)
    ) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ message: "File name must be 1 to 255 valid characters" });
    }
    const fileContent = await fs.promises.readFile(req.file.path);
    if (!isValidAttachmentContent(fileContent, req.file.mimetype)) {
      await fs.promises.unlink(req.file.path);
      return res.status(400).json({ message: "Uploaded file content does not match its file type" });
    }

    const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
    const fileUrl = `${BASE_URL}/uploads/${req.file.filename}`;

    const attachment = await prisma.taskAttachment.create({
      data: {
        taskId,
        uploadedById,
        fileName,
        fileUrl,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
      },
      include: {
        uploadedBy: { select: { id: true, fullName: true } },
      },
    });

    await cacheDel(KEYS.task(taskId));

    return res.status(201).json({ message: "File uploaded successfully", attachment });
  } catch (error) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(500).json({ message: "Failed to upload attachment", error: error.message });
  }
};

const deleteAttachment = async (req, res) => {
  try {
    const { taskId, attachmentId } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const attachment = await prisma.taskAttachment.findUnique({
      where: { id: attachmentId },
    });

    if (!attachment || attachment.taskId !== taskId) {
      return res.status(404).json({ message: "Attachment not found" });
    }

    if (attachment.uploadedById !== userId && userRole !== "ADMIN") {
      return res.status(403).json({ message: "Not authorized to delete this attachment" });
    }

    const filePath = path.join(__dirname, "../uploads", path.basename(attachment.fileUrl));
    fs.unlink(filePath, () => {}); 

    await prisma.taskAttachment.delete({ where: { id: attachmentId } });

    await cacheDel(KEYS.task(taskId));

    return res.status(200).json({ message: "Attachment deleted successfully" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete attachment", error: error.message });
  }
};

module.exports = {
  createTask,
  getTasks,
  getTaskById,
  editTask,
  deleteTask,
  assignTask,
  unassignTask,
  updateTaskStatus,
  updateTaskBlocker,
  reviewTask,
  submitTaskForReview,
  getComments,
  addComment,
  deleteComment,
  getAttachments,
  uploadAttachment,
  deleteAttachment,
};
