import { useState } from "react";

const resolveAvatarSource = (src) => {
  if (!src) return src;

  try {
    const avatarUrl = new URL(src);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(avatarUrl.hostname) ||
      !avatarUrl.pathname.startsWith("/uploads/avatars/")
    ) {
      return src;
    }

    const apiOrigin = new URL(
      import.meta.env.VITE_API_URL || "http://localhost:3000/api",
    ).origin;
    return `${apiOrigin}${avatarUrl.pathname}${avatarUrl.search}${avatarUrl.hash}`;
  } catch {
    return src;
  }
};

export default function Avatar({ src, name, className = "" }) {
  const [failedSrc, setFailedSrc] = useState("");
  const imageSrc = resolveAvatarSource(src);
  const showImage = Boolean(imageSrc) && failedSrc !== imageSrc;
  const initial = name?.trim()?.charAt(0)?.toUpperCase() || "?";

  return (
    <div
      className={`grid place-items-center overflow-hidden rounded-xl flex-shrink-0 font-bold ${className}`}
      role="img"
      aria-label={`${name || "User"} avatar`}
      style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt=""
          className="w-full h-full object-cover"
          onError={() => setFailedSrc(imageSrc)}
        />
      ) : (
        <span aria-hidden="true">{initial}</span>
      )}
    </div>
  );
}
