const makeTaskReminderKey = ({ taskId, userId, type, dueDate }) =>
  `${taskId}:${userId}:${type}:${new Date(dueDate).toISOString()}`;

const getTaskReminderRecipients = (task) => [
  ...new Set([
    ...(task.assignments || []).map((assignment) => assignment.userId),
    task.team?.managerId,
  ].filter(Boolean)),
];

module.exports = { makeTaskReminderKey, getTaskReminderRecipients };
