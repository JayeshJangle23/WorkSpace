const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const isPlainObject = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const validateRequestBody = (body) =>
  isPlainObject(body) ? null : "Request body must be an object";

const requestBodyMiddleware = (req, res, next) => {
  if (req.body === undefined) req.body = {};
  const error = validateRequestBody(req.body);
  if (error) return res.status(400).json({ message: error });
  return next();
};

const validateIdParam = (req, res, next, value, paramName) => {
  const error = validateId(value, paramName);
  if (error) return res.status(400).json({ message: error });
  return next();
};

const validateString = (
  value,
  label,
  { required = false, minLength = 0, maxLength = 1000, trim = true } = {},
) => {
  if (value === undefined || value === null) {
    return required ? `${label} is required` : null;
  }
  if (typeof value !== "string") return `${label} must be text`;
  if (value.length > maxLength) {
    return `${label} must be ${maxLength} characters or fewer`;
  }

  const normalized = trim ? value.trim() : value;
  if (required && normalized.length === 0) return `${label} is required`;
  if (normalized.length < minLength) {
    return `${label} must be at least ${minLength} characters`;
  }
  return null;
};

const validateEmail = (value, { required = true } = {}) => {
  const error = validateString(value, "Email", {
    required,
    minLength: 3,
    maxLength: 254,
  });
  if (error || value === undefined || value === null || value.trim() === "") {
    return error;
  }
  return EMAIL_PATTERN.test(value.trim()) ? null : "Enter a valid email address";
};

const validatePassword = (value, { required = true } = {}) =>
  validateString(value, "Password", {
    required,
    minLength: 8,
    maxLength: 128,
    trim: false,
  });

const validateId = (value, label = "ID", { required = true } = {}) => {
  if (value === undefined || value === null || value === "") {
    return required ? `${label} is required` : null;
  }
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    return `${label} is invalid`;
  }
  return null;
};

const validateEnum = (value, label, values, { required = true } = {}) => {
  if (value === undefined || value === null || value === "") {
    return required ? `${label} is required` : null;
  }
  return values.includes(value) ? null : `${label} is invalid`;
};

const validateIdArray = (
  value,
  label,
  { required = false, maxLength = 100 } = {},
) => {
  if (value === undefined) {
    return required ? `${label} is required` : null;
  }
  if (!Array.isArray(value)) return `${label} must be a list`;
  if (value.length > maxLength) {
    return `${label} cannot contain more than ${maxLength} items`;
  }
  const seen = new Set();
  for (const id of value) {
    const error = validateId(id, label);
    if (error) return error;
    if (seen.has(id)) return `${label} cannot contain duplicate items`;
    seen.add(id);
  }
  return null;
};

const validateDate = (value, label, { required = false } = {}) => {
  if (value === undefined || value === null || value === "") {
    return required ? `${label} is required` : null;
  }
  if (typeof value !== "string" || value.length > 40) {
    return `${label} must be a valid date`;
  }
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    const parsedDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (
      parsedDate.getUTCFullYear() !== Number(year) ||
      parsedDate.getUTCMonth() !== Number(month) - 1 ||
      parsedDate.getUTCDate() !== Number(day)
    ) {
      return `${label} must be a valid date`;
    }
    return null;
  }
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    return `${label} must be a valid date`;
  }
  const calendarError = validateDate(value.slice(0, 10), label);
  if (calendarError) return calendarError;
  return null;
};

const validateDateRange = (startDate, dueDate) => {
  const startError = validateDate(startDate, "Start date");
  if (startError) return startError;
  const dueError = validateDate(dueDate, "Due date");
  if (dueError) return dueError;
  if (
    startDate &&
    dueDate &&
    new Date(dueDate).getTime() < new Date(startDate).getTime()
  ) {
    return "Due date cannot be before start date";
  }
  return null;
};

const validateAllowedKeys = (body, allowedKeys) => {
  const unexpected = Object.keys(body).find((key) => !allowedKeys.includes(key));
  return unexpected ? `Unexpected field: ${unexpected}` : null;
};

const isValidAttachmentContent = (buffer, mimeType) => {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length === 0 ||
    typeof mimeType !== "string"
  ) return false;
  if (mimeType.startsWith("image/")) {
    const signatures = {
      "image/jpeg": buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
      "image/png": buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      "image/gif": ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString("ascii")),
      "image/webp": buffer.length >= 12 &&
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP",
    };
    return signatures[mimeType] === true;
  }
  if (mimeType === "application/pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (mimeType === "application/msword" || mimeType === "application/vnd.ms-excel") {
    return buffer.subarray(0, 8).equals(
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    );
  }
  if (
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  }
  if (mimeType === "application/zip") {
    return (
      buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ||
      buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    );
  }
  if (mimeType === "text/plain" || mimeType === "text/csv") {
    return !buffer.includes(0);
  }
  return false;
};

module.exports = {
  isPlainObject,
  validateRequestBody,
  requestBodyMiddleware,
  validateIdParam,
  validateString,
  validateEmail,
  validatePassword,
  validateId,
  validateEnum,
  validateIdArray,
  validateDate,
  validateDateRange,
  validateAllowedKeys,
  isValidAttachmentContent,
};
