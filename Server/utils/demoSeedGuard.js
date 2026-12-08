const LOCAL_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const assertDemoSeedAllowed = (env = process.env) => {
  if (env.NODE_ENV === "production") {
    throw new Error("Demo data cannot be seeded in production");
  }
  if (env.ALLOW_DEMO_SEED !== "true") {
    throw new Error("Set ALLOW_DEMO_SEED=true to confirm local demo seeding");
  }
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL must point to a local development database");
  }

  let hostname;
  try {
    hostname = new URL(env.DATABASE_URL).hostname;
  } catch {
    throw new Error("DATABASE_URL must be a valid local development connection");
  }
  if (!LOCAL_DATABASE_HOSTS.has(hostname)) {
    throw new Error("Demo data can only be seeded into a local database");
  }
};

module.exports = { assertDemoSeedAllowed };
