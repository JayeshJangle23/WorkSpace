require("dotenv").config();

const bcrypt = require("bcrypt");
const { assertDemoSeedAllowed } = require("../utils/demoSeedGuard");

assertDemoSeedAllowed();

const prisma = require("../config/db");
const {
  redis,
  cacheDel,
  cacheDelPattern,
  KEYS,
} = require("../config/redis");
const fs = require("fs");
const path = require("path");

const DEMO_PASSWORD = "DemoOnly!WorkSpace2026";
const people = [
  { id: "demo-admin", fullName: "Avery Admin", email: "demo.admin@example.com", role: "ADMIN" },
  { id: "demo-manager-product", fullName: "Morgan Product", email: "demo.manager.product@example.com", role: "MANAGER" },
  { id: "demo-manager-support", fullName: "Casey Support", email: "demo.manager.support@example.com", role: "MANAGER" },
  { id: "demo-employee-alex", fullName: "Alex Morgan", email: "demo.employee.alex@example.com", role: "EMPLOYEE" },
  { id: "demo-employee-sara", fullName: "Sara Lee", email: "demo.employee.sara@example.com", role: "EMPLOYEE" },
  { id: "demo-employee-jordan", fullName: "Jordan Taylor", email: "demo.employee.jordan@example.com", role: "EMPLOYEE" },
];

const upsertById = (model, record) => {
  const { id, ...update } = record;
  return model.upsert({ where: { id }, create: record, update });
};

const upsertByKey = (model, key, record) => {
  const { id, ...update } = record;
  return model.upsert({ where: { [key]: record[key] }, create: record, update });
};

const run = async () => {
  const expectedEmailById = new Map(
    people.map((person) => [person.id, person.email]),
  );
  const identityCollisions = await prisma.user.findMany({
    where: {
      OR: [
        { id: { in: people.map((person) => person.id) } },
        { email: { in: people.map((person) => person.email) } },
      ],
    },
    select: { id: true, email: true },
  });
  if (
    identityCollisions.some(
      (user) => expectedEmailById.get(user.id) !== user.email,
    )
  ) {
    throw new Error("A demo account identifier or email is already in use; no data was written");
  }

  const now = new Date();
  const hoursFromNow = (hours) => new Date(now.getTime() + hours * 60 * 60 * 1000);
  const daysAgo = (days) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userRecords = people.map((person) => ({
    ...person,
    passwordHash,
    isActive: true,
  }));
  const teams = [
    {
      id: "demo-team-product",
      name: "Product Launch",
      description: "Plan and deliver a smooth product launch.",
      managerId: "demo-manager-product",
      isActive: true,
    },
    {
      id: "demo-team-support",
      name: "Customer Care",
      description: "Help customers get timely, friendly support.",
      managerId: "demo-manager-support",
      isActive: true,
    },
  ];
  const tasks = [
    {
      id: "demo-task-launch-plan",
      title: "Prepare the launch plan",
      description: "Agree on launch steps, owners, and dates.",
      status: "TODO",
      priority: "HIGH",
      reviewStatus: "NOT_SUBMITTED",
      startDate: daysAgo(1),
      dueDate: hoursFromNow(120),
      completedAt: null,
      reviewedAt: null,
      reviewNote: null,
      blockerDescription: null,
      blockerResolution: null,
      blockedAt: null,
      blockerResolvedAt: null,
      teamId: "demo-team-product",
      createdById: "demo-manager-product",
      reviewedById: null,
      createdAt: daysAgo(1),
    },
    {
      id: "demo-task-api-access",
      title: "Get access to the test environment",
      description: "Confirm the launch team can test the release safely.",
      status: "BLOCKED",
      priority: "URGENT",
      reviewStatus: "NOT_SUBMITTED",
      startDate: daysAgo(2),
      dueDate: hoursFromNow(72),
      completedAt: null,
      reviewedAt: null,
      reviewNote: null,
      blockerDescription: "Waiting for the customer to provide test credentials.",
      blockerResolution: null,
      blockedAt: hoursFromNow(-3),
      blockerResolvedAt: null,
      teamId: "demo-team-product",
      createdById: "demo-manager-product",
      reviewedById: null,
      createdAt: daysAgo(2),
    },
    {
      id: "demo-task-qa-review",
      title: "Review the release test results",
      description: "Check the final test report and approve the release.",
      status: "IN_REVIEW",
      priority: "HIGH",
      reviewStatus: "PENDING",
      startDate: daysAgo(2),
      dueDate: hoursFromNow(48),
      completedAt: null,
      reviewedAt: null,
      reviewNote: null,
      blockerDescription: null,
      blockerResolution: null,
      blockedAt: null,
      blockerResolvedAt: null,
      teamId: "demo-team-product",
      createdById: "demo-manager-product",
      reviewedById: null,
      createdAt: daysAgo(1),
    },
    {
      id: "demo-task-release-checklist",
      title: "Finish the release checklist",
      description: "Confirm owners, communications, and launch-day checks.",
      status: "COMPLETED",
      priority: "MEDIUM",
      reviewStatus: "APPROVED",
      startDate: daysAgo(5),
      dueDate: daysAgo(2),
      completedAt: daysAgo(3),
      reviewedAt: daysAgo(3),
      reviewNote: "Checklist reviewed and approved.",
      blockerDescription: null,
      blockerResolution: null,
      blockedAt: null,
      blockerResolvedAt: null,
      teamId: "demo-team-product",
      createdById: "demo-manager-product",
      reviewedById: "demo-manager-product",
      createdAt: daysAgo(5),
    },
    {
      id: "demo-task-support-workflow",
      title: "Improve the new-customer welcome flow",
      description: "Make the first response clear and helpful for new customers.",
      status: "IN_PROGRESS",
      priority: "MEDIUM",
      reviewStatus: "NOT_SUBMITTED",
      startDate: daysAgo(1),
      dueDate: hoursFromNow(18),
      completedAt: null,
      reviewedAt: null,
      reviewNote: null,
      blockerDescription: null,
      blockerResolution: null,
      blockedAt: null,
      blockerResolvedAt: null,
      teamId: "demo-team-support",
      createdById: "demo-manager-support",
      reviewedById: null,
      createdAt: daysAgo(1),
    },
    {
      id: "demo-task-overdue-support",
      title: "Send the weekly customer update",
      description: "Summarize open customer questions and next steps.",
      status: "TODO",
      priority: "HIGH",
      reviewStatus: "NOT_SUBMITTED",
      startDate: daysAgo(3),
      dueDate: daysAgo(1),
      completedAt: null,
      reviewedAt: null,
      reviewNote: null,
      blockerDescription: null,
      blockerResolution: null,
      blockedAt: null,
      blockerResolvedAt: null,
      teamId: "demo-team-support",
      createdById: "demo-manager-support",
      reviewedById: null,
      createdAt: daysAgo(3),
    },
  ];
  const assignments = [
    ["demo-task-launch-plan", "demo-employee-alex", "demo-manager-product"],
    ["demo-task-launch-plan", "demo-employee-sara", "demo-manager-product"],
    ["demo-task-api-access", "demo-employee-alex", "demo-manager-product"],
    ["demo-task-qa-review", "demo-employee-sara", "demo-manager-product"],
    ["demo-task-release-checklist", "demo-employee-alex", "demo-manager-product"],
    ["demo-task-release-checklist", "demo-employee-sara", "demo-manager-product"],
    ["demo-task-support-workflow", "demo-employee-jordan", "demo-manager-support"],
    ["demo-task-support-workflow", "demo-employee-sara", "demo-manager-support"],
    ["demo-task-overdue-support", "demo-employee-jordan", "demo-manager-support"],
  ];
  const memberships = [
    ["demo-team-product", "demo-manager-product", "MANAGER"],
    ["demo-team-product", "demo-employee-alex", "EMPLOYEE"],
    ["demo-team-product", "demo-employee-sara", "EMPLOYEE"],
    ["demo-team-support", "demo-manager-support", "MANAGER"],
    ["demo-team-support", "demo-employee-jordan", "EMPLOYEE"],
    ["demo-team-support", "demo-employee-sara", "EMPLOYEE"],
  ];
  const conversations = [
    {
      id: "demo-conversation-direct",
      type: "DIRECT",
      teamId: null,
      title: null,
      memberIds: ["demo-manager-product", "demo-employee-alex"],
    },
    {
      id: "demo-conversation-group",
      type: "GROUP",
      teamId: null,
      title: "Launch Crew",
      memberIds: ["demo-manager-product", "demo-employee-alex", "demo-employee-sara"],
    },
    {
      id: "demo-conversation-team",
      type: "TEAM",
      teamId: "demo-team-product",
      title: "Product Launch",
      memberIds: ["demo-manager-product", "demo-employee-alex", "demo-employee-sara"],
    },
  ];
  const messages = [
    {
      id: "demo-message-direct-1",
      conversationId: "demo-conversation-direct",
      senderId: "demo-manager-product",
      content: "Welcome! Please review the launch plan when you have a moment.",
      createdAt: hoursFromNow(-4),
    },
    {
      id: "demo-message-direct-2",
      conversationId: "demo-conversation-direct",
      senderId: "demo-employee-alex",
      content: "I have started it. I will report any blockers here.",
      createdAt: hoursFromNow(-3),
    },
    {
      id: "demo-message-group-1",
      conversationId: "demo-conversation-group",
      senderId: "demo-employee-sara",
      content: "The test results are ready for a manager review.",
      createdAt: hoursFromNow(-2),
    },
    {
      id: "demo-message-team-1",
      conversationId: "demo-conversation-team",
      senderId: "demo-manager-product",
      content: "Quick check-in: what needs attention before launch?",
      createdAt: hoursFromNow(-1),
    },
    {
      id: "demo-message-team-2",
      conversationId: "demo-conversation-team",
      senderId: "demo-employee-alex",
      content: "Test access is the main blocker; I have added the details to the task.",
      createdAt: hoursFromNow(-0.5),
    },
  ];

  await prisma.$transaction(async (tx) => {
    for (const user of userRecords) await upsertById(tx.user, user);
    for (const team of teams) await upsertById(tx.team, team);

    for (const [teamId, userId, role] of memberships) {
      await tx.teamMember.upsert({
        where: { teamId_userId: { teamId, userId } },
        create: { id: `demo-member-${teamId}-${userId}`, teamId, userId, role },
        update: { role },
      });
    }

    for (const task of tasks) await upsertById(tx.task, task);
    for (const [taskId, userId, assignedById] of assignments) {
      await tx.taskAssignment.upsert({
        where: { taskId_userId: { taskId, userId } },
        create: {
          id: `demo-assignment-${taskId}-${userId}`,
          taskId,
          userId,
          assignedById,
        },
        update: { assignedById },
      });
    }

    const comments = [
      {
        id: "demo-comment-launch-plan",
        taskId: "demo-task-launch-plan",
        authorId: "demo-manager-product",
        content: "Please add an owner and date beside each launch step.",
        createdAt: hoursFromNow(-5),
      },
      {
        id: "demo-comment-blocker",
        taskId: "demo-task-api-access",
        authorId: "demo-employee-alex",
        content: "I have requested the test credentials and will update this task when they arrive.",
        createdAt: hoursFromNow(-2),
      },
      {
        id: "demo-comment-review",
        taskId: "demo-task-qa-review",
        authorId: "demo-employee-sara",
        content: "The final test report is attached for review.",
        createdAt: hoursFromNow(-1),
      },
    ];
    for (const comment of comments) {
      await upsertById(tx.taskComment, comment);
    }

    const attachmentPath = path.join(__dirname, "..", "uploads", "demo-project-brief.txt");
    const attachmentSize = fs.statSync(attachmentPath).size;
    await tx.taskAttachment.upsert({
      where: { id: "demo-attachment-project-brief" },
      create: {
        id: "demo-attachment-project-brief",
        taskId: "demo-task-launch-plan",
        uploadedById: "demo-manager-product",
        fileName: "Demo Project Brief.txt",
        fileUrl: `http://localhost:${process.env.PORT || 3000}/uploads/demo-project-brief.txt`,
        mimeType: "text/plain",
        fileSize: attachmentSize,
      },
      update: {
        taskId: "demo-task-launch-plan",
        uploadedById: "demo-manager-product",
        fileName: "Demo Project Brief.txt",
        fileUrl: `http://localhost:${process.env.PORT || 3000}/uploads/demo-project-brief.txt`,
        mimeType: "text/plain",
        fileSize: attachmentSize,
      },
    });

    for (const conversation of conversations) {
      const { memberIds, ...record } = conversation;
      await upsertById(tx.conversation, record);
      for (const userId of memberIds) {
        await tx.conversationMember.upsert({
          where: { conversationId_userId: { conversationId: record.id, userId } },
          create: {
            id: `demo-conversation-member-${record.id}-${userId}`,
            conversationId: record.id,
            userId,
            lastReadAt: now,
          },
          update: { lastReadAt: now },
        });
      }
    }

    for (const message of messages) {
      await upsertById(tx.message, message);
      const conversation = conversations.find(
        (item) => item.id === message.conversationId,
      );
      for (const userId of conversation.memberIds) {
        if (userId === message.senderId) continue;
        await tx.messageReadReceipt.upsert({
          where: { messageId_userId: { messageId: message.id, userId } },
          create: {
            id: `demo-read-${message.id}-${userId}`,
            messageId: message.id,
            userId,
          },
          update: {},
        });
      }
    }
    for (const conversation of conversations) {
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { updatedAt: now },
      });
    }

    const notifications = [
      ["demo-notification-assigned", "demo-employee-alex", "TASK_ASSIGNED", "New task assigned", "You are assigned to Prepare the launch plan.", { taskId: "demo-task-launch-plan" }],
      ["demo-notification-blocked", "demo-manager-product", "TASK_UPDATED", "Task Blocked", "Get access to the test environment is waiting for test credentials.", { taskId: "demo-task-api-access" }],
      ["demo-notification-comment", "demo-employee-sara", "TASK_COMMENT", "New task comment", "A teammate commented on the release test results.", { taskId: "demo-task-qa-review" }],
      ["demo-notification-review", "demo-manager-product", "TASK_UPDATED", "Task Submitted for Review", "Review the release test results is ready for review.", { taskId: "demo-task-qa-review" }],
      ["demo-notification-message", "demo-employee-sara", "MESSAGE", "New team message", "There is a new message in Product Launch.", { conversationId: "demo-conversation-team" }],
      ["demo-notification-team", "demo-employee-jordan", "TEAM_ADDED", "Welcome to Customer Care", "You have been added to the Customer Care team.", { teamId: "demo-team-support" }],
    ];
    for (const [id, userId, type, title, body, data] of notifications) {
      await upsertById(tx.notification, {
        id,
        userId,
        type,
        title,
        body,
        data,
        isRead: false,
        readAt: null,
      });
    }

    await upsertByKey(tx.systemSetting, "key", {
      id: "demo-setting-task-reminders-enabled",
      key: "task_reminders_enabled",
      value: true,
      description: "Send in-app deadline reminders for assigned tasks.",
    });
    await upsertByKey(tx.systemSetting, "key", {
      id: "demo-setting-task-reminder-hours",
      key: "task_reminder_hours",
      value: 24,
      description: "Hours before a task deadline to send a reminder (1-168).",
    });

    const activities = [
      ["demo-activity-task-created", "demo-manager-product", "CREATED_TASK", "Task", "demo-task-launch-plan", { title: "Prepare the launch plan" }],
      ["demo-activity-blocker-reported", "demo-employee-alex", "UPDATED_TASK_STATUS", "Task", "demo-task-api-access", { status: "BLOCKED" }],
      ["demo-activity-review-submitted", "demo-employee-sara", "SUBMITTED_TASK_FOR_REVIEW", "Task", "demo-task-qa-review", {}],
      ["demo-activity-task-approved", "demo-manager-product", "REVIEWED_TASK", "Task", "demo-task-release-checklist", { reviewStatus: "APPROVED" }],
      ["demo-activity-setting", "demo-admin", "UPDATED_SYSTEM_SETTING", "SystemSetting", "task_reminder_hours", { key: "task_reminder_hours" }],
    ];
    for (const [id, actorId, action, entityType, entityId, metadata] of activities) {
      await upsertById(tx.activityLog, {
        id,
        actorId,
        action,
        entityType,
        entityId,
        metadata,
        createdAt: hoursFromNow(-6),
      });
    }
  });

  await Promise.all([
    cacheDelPattern("dashboard:*"),
    cacheDelPattern("tasks:*"),
    cacheDelPattern("teams:*"),
    cacheDelPattern("users:*"),
    ...people.map((person) =>
      cacheDel(KEYS.notifications(person.id), KEYS.notificationsUnread(person.id)),
    ),
  ]);

  console.log("Demo data ready: 6 accounts, 2 teams, 6 tasks, 3 conversations, sample messages, comments, attachment, notifications, and activity.");
  console.log(`Local demo password for all accounts: ${DEMO_PASSWORD}`);
};

run()
  .catch((error) => {
    console.error("Demo data seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    redis.disconnect();
  });
