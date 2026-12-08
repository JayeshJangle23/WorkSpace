const multer = require("multer");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.mimetype)) {
      return callback(null, true);
    }
    return callback(new Error("Choose a JPEG, PNG, GIF, or WebP image"));
  },
});

const uploadAvatar = (req, res, next) => {
  upload.single("avatar")(req, res, (error) => {
    if (!error) return next();
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ message: error.message });
  });
};

module.exports = uploadAvatar;
