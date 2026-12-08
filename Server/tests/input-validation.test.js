const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateRequestBody,
  requestBodyMiddleware,
  validateIdParam,
  validateString,
  validateEmail,
  validatePassword,
  validateId,
  validateEnum,
  validateIdArray,
  validateDateRange,
  validateAllowedKeys,
  isValidAttachmentContent,
} = require("../utils/inputValidation");

test("request bodies and strings reject malformed and oversized input", () => {
  assert.equal(validateRequestBody({ title: "Task" }), null);
  assert.match(validateRequestBody(null), /object/);
  assert.match(validateRequestBody([]), /object/);
  let calledNext = false;
  const response = {
    statusCode: 0,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  requestBodyMiddleware({ body: [] }, response, () => { calledNext = true; });
  assert.equal(response.statusCode, 400);
  assert.equal(calledNext, false);
  const validResponse = { ...response, statusCode: 0, body: null };
  requestBodyMiddleware({ body: undefined }, validResponse, () => { calledNext = true; });
  assert.equal(validResponse.statusCode, 0);
  assert.deepEqual(validResponse.body, null);
  assert.equal(calledNext, true);
  assert.match(validateString("  ", "Name", { required: true }), /required/);
  assert.match(validateString("long", "Name", { maxLength: 3 }), /3 characters/);
  assert.match(validateString("     x", "Name", { maxLength: 3 }), /3 characters/);
  assert.match(validateString(4, "Name"), /text/);
});

test("email, password, enum, and ID inputs are checked", () => {
  assert.equal(validateEmail(" person@example.com "), null);
  assert.match(validateEmail("person@invalid"), /valid email/);
  assert.match(validateEmail("x".repeat(250) + "@example.com"), /254 characters/);
  assert.equal(validatePassword("long enough"), null);
  assert.match(validatePassword("short"), /8 characters/);
  assert.match(validatePassword("x".repeat(129)), /128 characters/);
  assert.equal(validateEnum("HIGH", "Priority", ["LOW", "HIGH"]), null);
  assert.match(validateEnum("INVALID", "Priority", ["LOW", "HIGH"]), /invalid/);
  assert.equal(validateId("c123abc"), null);
  assert.match(validateId("bad/id"), /invalid/);
});

test("ID lists and task date ranges reject invalid values", () => {
  assert.equal(validateIdArray(["c123", "c456"], "Assignees"), null);
  assert.match(validateIdArray("c123", "Assignees"), /list/);
  assert.match(validateIdArray(null, "Assignees"), /list/);
  assert.match(validateIdArray(["c123", "c123"], "Assignees"), /duplicate/);
  assert.match(validateIdArray(Array(101).fill("c123"), "Assignees"), /100 items/);
  assert.equal(
    validateDateRange("2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"),
    null,
  );
  assert.match(validateDateRange("not a date", null), /valid date/);
  assert.match(validateDateRange("2026-02-31", null), /valid date/);
  assert.match(validateDateRange("2026-02-31T12:00:00.000Z", null), /valid date/);
  assert.match(
    validateDateRange("2026-12-02T00:00:00.000Z", "2026-12-01T00:00:00.000Z"),
    /cannot be before/,
  );
});

test("route IDs are rejected before reaching database queries", () => {
  let nextCalled = false;
  const response = {
    statusCode: 0,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  validateIdParam({}, response, () => { nextCalled = true; }, "../invalid", "taskId");
  assert.equal(response.statusCode, 400);
  assert.equal(nextCalled, false);
  validateIdParam({}, response, () => { nextCalled = true; }, "c123abc", "taskId");
  assert.equal(nextCalled, true);
});

test("unknown fields can be rejected instead of silently ignored", () => {
  assert.equal(validateAllowedKeys({ title: "Task" }, ["title"]), null);
  assert.match(validateAllowedKeys({ title: "Task", isAdmin: true }, ["title"]), /Unexpected field/);
});

test("attachment uploads must have content matching their declared type", () => {
  assert.equal(isValidAttachmentContent(Buffer.from("%PDF-1.7"), "application/pdf"), true);
  assert.equal(isValidAttachmentContent(Buffer.from("not a PDF"), "application/pdf"), false);
  assert.equal(isValidAttachmentContent(Buffer.from("title,description"), "text/csv"), true);
  assert.equal(isValidAttachmentContent(Buffer.from([0x00, 0x01]), "text/plain"), false);
  assert.equal(isValidAttachmentContent(Buffer.from("GIF89a"), "image/gif"), true);
});
