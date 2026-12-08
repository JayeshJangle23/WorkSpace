const test = require("node:test");
const assert = require("node:assert/strict");
const { assertDemoSeedAllowed } = require("../utils/demoSeedGuard");

const localEnv = {
  ALLOW_DEMO_SEED: "true",
  NODE_ENV: "development",
  DATABASE_URL: "postgresql://demo:demo@localhost:5432/workspace",
};

test("demo seeding requires an explicit confirmation flag", () => {
  assert.throws(
    () => assertDemoSeedAllowed({ ...localEnv, ALLOW_DEMO_SEED: "false" }),
    /Set ALLOW_DEMO_SEED=true/,
  );
});

test("demo seeding is forbidden in production", () => {
  assert.throws(
    () => assertDemoSeedAllowed({ ...localEnv, NODE_ENV: "production" }),
    /cannot be seeded in production/,
  );
});

test("demo seeding is restricted to local databases", () => {
  assert.doesNotThrow(() => assertDemoSeedAllowed(localEnv));
  assert.throws(
    () => assertDemoSeedAllowed({
      ...localEnv,
      DATABASE_URL: "postgresql://demo:demo@db.example.com:5432/workspace",
    }),
    /only be seeded into a local database/,
  );
});

test("local socket presence counts multiple connections and cleans up", () => {
  const { createLocalSocketPresence } = require("../utils/localSocketPresence");
  const presence = createLocalSocketPresence();

  assert.equal(presence.add("employee-1", "socket-a"), 1);
  assert.equal(presence.add("employee-1", "socket-b"), 2);
  assert.equal(presence.contains("employee-1", "socket-a"), true);
  assert.equal(presence.remove("employee-1", "socket-a"), 1);
  assert.equal(presence.contains("employee-1", "socket-a"), false);
  assert.equal(presence.remove("employee-1", "socket-b"), 0);
});

test("local job lock rejects concurrent work and releases afterward", async () => {
  const { createLocalJobLock } = require("../utils/localJobLock");
  const lock = createLocalJobLock();
  let releaseFirst;
  const first = lock(() => new Promise((resolve) => { releaseFirst = resolve; }));
  const concurrent = await lock(async () => "not run");

  assert.equal(concurrent.acquired, false);
  releaseFirst("finished");
  assert.deepEqual(await first, { acquired: true, value: "finished" });
  assert.deepEqual(await lock(async () => "again"), { acquired: true, value: "again" });
});
