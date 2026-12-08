const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const MIME_EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

const getAvatarDirectory = (env = process.env) => {
  const configuredDirectory = env.AVATAR_UPLOAD_DIR?.trim();
  return configuredDirectory
    ? path.resolve(configuredDirectory)
    : path.join(__dirname, "../uploads/avatars");
};

const avatarDirectory = getAvatarDirectory();

const getPublicOrigin = (env = process.env) => {
  const localUrl = `http://localhost:${env.PORT || 3000}`;
  let baseUrlIsLocal = false;
  if (env.BASE_URL && env.RENDER_EXTERNAL_URL) {
    try {
      baseUrlIsLocal = ["localhost", "127.0.0.1", "::1"].includes(
        new URL(env.BASE_URL).hostname,
      );
    } catch {
      baseUrlIsLocal = false;
    }
  }
  const configuredUrl =
    (baseUrlIsLocal ? env.RENDER_EXTERNAL_URL : env.BASE_URL) ||
    env.RENDER_EXTERNAL_URL ||
    localUrl;
  const parsedUrl = new URL(configuredUrl);
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("BASE_URL must use http:// or https://");
  }
  return parsedUrl.origin;
};

const validateAvatarUrl = (value) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new Error("Avatar URL must be a web address");
  }
  if (value.length > 2048) {
    throw new Error("Avatar URL must be 2048 characters or fewer");
  }

  const avatarUrl = value.trim();
  if (!avatarUrl) return null;

  let parsedUrl;
  try {
    parsedUrl = new URL(avatarUrl);
  } catch {
    throw new Error("Enter a valid image URL beginning with http:// or https://");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("Avatar URL must use http:// or https://");
  }
  if (
    parsedUrl.origin === getPublicOrigin() &&
    parsedUrl.pathname.startsWith("/uploads/avatars/")
  ) {
    throw new Error("Upload this image instead of using a server upload URL");
  }

  return avatarUrl;
};

const isValidAvatarImage = (buffer, mimeType) => {
  if (!Buffer.isBuffer(buffer) || !MIME_EXTENSIONS[mimeType]) return false;

  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  }
  if (mimeType === "image/gif") {
    const header = buffer.subarray(0, 6).toString("ascii");
    return header === "GIF87a" || header === "GIF89a";
  }
  if (mimeType === "image/webp") {
    return buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return false;
};

const saveAvatar = async (file) => {
  const extension = MIME_EXTENSIONS[file.mimetype];
  if (!extension || !isValidAvatarImage(file.buffer, file.mimetype)) {
    throw new Error("The uploaded file is not a valid supported image");
  }
  const baseUrl = getPublicOrigin();

  await fs.mkdir(avatarDirectory, { recursive: true });
  const fileName = `avatar-${crypto.randomUUID()}${extension}`;
  const filePath = path.join(avatarDirectory, fileName);
  await fs.writeFile(filePath, file.buffer, { flag: "wx" });

  return {
    filePath,
    avatarUrl: `${baseUrl}/uploads/avatars/${fileName}`,
  };
};

const getManagedAvatarPath = (avatarUrl) => {
  if (typeof avatarUrl !== "string") return null;
  let parsedUrl;
  try {
    parsedUrl = new URL(avatarUrl);
    if (parsedUrl.origin !== getPublicOrigin()) return null;
  } catch {
    return null;
  }

  const pathname = parsedUrl.pathname;
  const prefix = "/uploads/avatars/";
  if (!pathname.startsWith(prefix)) return null;
  const fileName = path.basename(pathname);
  if (
    fileName !== pathname.slice(prefix.length) ||
    !/^avatar-[a-f0-9-]+\.(jpg|png|gif|webp)$/i.test(fileName)
  ) {
    return null;
  }
  return path.join(avatarDirectory, fileName);
};

const removeManagedAvatar = async (avatarUrl) => {
  const filePath = getManagedAvatarPath(avatarUrl);
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Could not remove previous avatar image:", error.message);
    }
  }
};

module.exports = {
  avatarDirectory,
  getPublicOrigin,
  getAvatarDirectory,
  validateAvatarUrl,
  isValidAvatarImage,
  saveAvatar,
  getManagedAvatarPath,
  removeManagedAvatar,
};
