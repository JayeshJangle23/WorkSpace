const getRuntimeConfig = (env = process.env) => {
  const isProduction = env.NODE_ENV === "production";

  if (!env.JWT_SECRET) {
    throw new Error("JWT_SECRET must be configured");
  }

  if (isProduction && env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters in production");
  }

  const configuredOrigins = env.CLIENT_ORIGINS || env.CLIENT_ORIGIN;
  if (isProduction && !configuredOrigins) {
    throw new Error("CLIENT_ORIGINS must be configured in production");
  }

  const allowedOrigins = (configuredOrigins || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!allowedOrigins.length) {
    throw new Error("At least one client origin must be configured");
  }

  return {
    allowedOrigins,
    cookieSecure: isProduction,
    cookieSameSite: isProduction ? "none" : "lax",
  };
};

module.exports = { getRuntimeConfig };
