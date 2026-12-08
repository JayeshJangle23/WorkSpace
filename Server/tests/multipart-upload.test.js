const test = require("node:test");
const { after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const uploadAvatar = require("../middleware/avatarUploadMiddleware");
const uploadAttachment = require("../middleware/uploadMiddleware");

const app = express();
app.post("/avatar", uploadAvatar, (req, res) => {
  res.status(200).json({ filename: req.file.originalname });
});
app.post("/attachment", uploadAttachment, (req, res) => {
  res.status(200).json({ filename: req.file.filename });
});

const server = app.listen(0, "127.0.0.1");
const serverReady = new Promise((resolve, reject) => {
  server.once("listening", resolve);
  server.once("error", reject);
});

after(() => new Promise((resolve, reject) => {
  server.close((error) => error ? reject(error) : resolve());
}));

const uploadFile = async (endpoint, fieldName, contentType, filename) => {
  await serverReady;
  const form = new FormData();
  form.append(fieldName, new Blob(["test upload"], { type: contentType }), filename);
  return fetch(`http://127.0.0.1:${server.address().port}${endpoint}`, {
    method: "POST",
    body: form,
  });
};

test("avatar endpoint accepts one multipart image part", async () => {
  const response = await uploadFile(
    "/avatar",
    "avatar",
    "image/png",
    "avatar.png",
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { filename: "avatar.png" });
});

test("attachment endpoint accepts one multipart file part", async () => {
  const response = await uploadFile(
    "/attachment",
    "file",
    "text/plain",
    "notes.txt",
  );
  assert.equal(response.status, 200);
  const { filename } = await response.json();
  assert.match(filename, /^\d+-\d+\.txt$/);
  await fs.unlink(path.join(__dirname, "../uploads", filename));
});
