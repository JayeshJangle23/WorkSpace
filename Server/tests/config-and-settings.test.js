const test = require("node:test");
const assert = require("node:assert/strict");
const { getRuntimeConfig } = require("../config/runtimeConfig");
const { parseSettingValue } = require("../controllers/settingsController");

test("runtime config requires a JWT secret and strong production secrets", () => {
  assert.throws(() => getRuntimeConfig({}), /JWT_SECRET must be configured/);
  assert.throws(
    () => getRuntimeConfig({ NODE_ENV: "production", JWT_SECRET: "short", CLIENT_ORIGINS: "https://app.example.com" }),
    /at least 32 characters/,
  );
});

test("production runtime config restricts origins and secures cookies", () => {
  const config = getRuntimeConfig({
    NODE_ENV: "production",
    JWT_SECRET: "x".repeat(32),
    CLIENT_ORIGINS: "https://app.example.com, https://admin.example.com ",
  });
  assert.deepEqual(config.allowedOrigins, [
    "https://app.example.com",
    "https://admin.example.com",
  ]);
  assert.equal(config.cookieSecure, true);
  assert.equal(config.cookieSameSite, "none");
});

test("development config defaults to the local client origin", () => {
  assert.deepEqual(
    getRuntimeConfig({ JWT_SECRET: "development-secret" }),
    {
      allowedOrigins: ["http://localhost:5173"],
      cookieSecure: false,
      cookieSameSite: "lax",
    },
  );
});

test("production config rejects an empty allowlist", () => {
  assert.throws(
    () => getRuntimeConfig({
      NODE_ENV: "production",
      JWT_SECRET: "x".repeat(32),
      CLIENT_ORIGINS: " , ",
    }),
    /At least one client origin/,
  );
});

test("system setting values must contain valid JSON when sent as text", () => {
  assert.equal(parseSettingValue("24"), 24);
  assert.equal(parseSettingValue("true"), true);
  assert.throws(() => parseSettingValue("not-json"), /valid JSON/);
});
