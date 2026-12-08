const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateAvatarUrl,
  isValidAvatarImage,
  getManagedAvatarPath,
  avatarDirectory,
  getPublicOrigin,
  getAvatarDirectory,
} = require("../utils/avatarUtils");

test("avatar URLs use Render's public origin when BASE_URL is unset or local", () => {
  const renderOrigin = "https://workspace-team-management.onrender.com";
  assert.equal(
    getPublicOrigin({ RENDER_EXTERNAL_URL: renderOrigin }),
    renderOrigin,
  );
  assert.equal(
    getPublicOrigin({
      BASE_URL: "http://localhost:3000",
      RENDER_EXTERNAL_URL: renderOrigin,
    }),
    renderOrigin,
  );
  assert.equal(
    getPublicOrigin({
      BASE_URL: "https://api.example.com",
      RENDER_EXTERNAL_URL: renderOrigin,
    }),
    "https://api.example.com",
  );
});

test("avatar upload directory can be placed on a persistent disk", () => {
  assert.equal(typeof avatarDirectory, "string");
  assert.match(avatarDirectory, /uploads[\\/]avatars$/);
  assert.equal(
    getAvatarDirectory({ AVATAR_UPLOAD_DIR: "persistent/avatars" }),
    require("path").resolve("persistent/avatars"),
  );
});

test("avatar URLs are optional but only allow HTTP and HTTPS addresses", () => {
  assert.equal(validateAvatarUrl(undefined), undefined);
  assert.equal(validateAvatarUrl(""), null);
  assert.equal(validateAvatarUrl(" https://images.example.com/avatar.png "), "https://images.example.com/avatar.png");
  assert.throws(() => validateAvatarUrl("javascript:alert(1)"), /http:\/\/ or https:\/\//);
  assert.throws(() => validateAvatarUrl("not-a-url"), /valid image URL/);
});

test("avatar uploads must match supported image file signatures", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const gif = Buffer.from("GIF89a");
  const webp = Buffer.from("RIFF0000WEBP");
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);

  assert.equal(isValidAvatarImage(png, "image/png"), true);
  assert.equal(isValidAvatarImage(gif, "image/gif"), true);
  assert.equal(isValidAvatarImage(webp, "image/webp"), true);
  assert.equal(isValidAvatarImage(jpeg, "image/jpeg"), true);
  assert.equal(isValidAvatarImage(png, "image/jpeg"), false);
  assert.equal(isValidAvatarImage(Buffer.from("text"), "text/plain"), false);
});

test("avatar cleanup only resolves generated files from the avatar directory", () => {
  const appOrigin = new URL(
    process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
  ).origin;
  const generatedUrl = `${appOrigin}/uploads/avatars/avatar-123e4567-e89b-12d3-a456-426614174000.jpg`;
  assert.match(
    getManagedAvatarPath(generatedUrl),
    /uploads[\\/]avatars[\\/]avatar-123e4567-e89b-12d3-a456-426614174000\.jpg$/,
  );
  assert.equal(
    getManagedAvatarPath(`${appOrigin}/uploads/avatars/../../.env`),
    null,
  );
  assert.equal(getManagedAvatarPath("https://images.example.com/photo.jpg"), null);
  assert.equal(
    getManagedAvatarPath("https://images.example.com/uploads/avatars/avatar-123e4567-e89b-12d3-a456-426614174000.jpg"),
    null,
  );
  assert.throws(() => validateAvatarUrl(generatedUrl), /Upload this image instead/);
});
