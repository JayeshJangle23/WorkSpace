const ALLOWED_TASK_STATUSES = [
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "COMPLETED",
  "BLOCKED",
];

const validateTaskStatusChange = (status, blockerDescription) => {
  if (!ALLOWED_TASK_STATUSES.includes(status)) {
    return "Invalid task status";
  }

  if (status === "BLOCKED") {
    if (typeof blockerDescription !== "string" || !blockerDescription.trim()) {
      return "Describe what is blocking this task";
    }

    if (blockerDescription.length > 1000 || blockerDescription.trim().length > 1000) {
      return "Blocker description must be 1000 characters or fewer";
    }
  }

  return null;
};

module.exports = { ALLOWED_TASK_STATUSES, validateTaskStatusChange };
