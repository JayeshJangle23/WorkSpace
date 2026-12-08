const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateTaskStatusChange,
} = require("../utils/taskStatusValidation");
const {
  getTaskReminderRecipients,
  makeTaskReminderKey,
} = require("../utils/taskReminderHelpers");

test("blocked tasks require a non-empty reason within the size limit", () => {
  assert.equal(validateTaskStatusChange("BLOCKED", ""), "Describe what is blocking this task");
  assert.equal(validateTaskStatusChange("BLOCKED", "   "), "Describe what is blocking this task");
  assert.equal(validateTaskStatusChange("BLOCKED", "Waiting for access"), null);
  assert.equal(validateTaskStatusChange("BLOCKED", "x".repeat(1001)), "Blocker description must be 1000 characters or fewer");
});

test("task statuses outside the supported workflow are rejected", () => {
  assert.equal(validateTaskStatusChange("DONE", ""), "Invalid task status");
  assert.equal(validateTaskStatusChange("IN_PROGRESS", ""), null);
});

test("reminders go to each assignee and the manager only once", () => {
  assert.deepEqual(
    getTaskReminderRecipients({
      assignments: [{ userId: "employee-1" }, { userId: "employee-1" }, { userId: "employee-2" }],
      team: { managerId: "manager-1" },
    }),
    ["employee-1", "employee-2", "manager-1"],
  );
});

test("reminder keys are stable but change when the deadline changes", () => {
  const task = {
    taskId: "task-1",
    userId: "employee-1",
    type: "TASK_DUE_SOON",
    dueDate: "2026-12-05T10:00:00.000Z",
  };

  assert.equal(makeTaskReminderKey(task), makeTaskReminderKey(task));
  assert.notEqual(
    makeTaskReminderKey(task),
    makeTaskReminderKey({ ...task, dueDate: "2026-12-06T10:00:00.000Z" }),
  );
});
