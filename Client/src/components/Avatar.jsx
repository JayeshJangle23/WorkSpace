import { useState } from "react";

export default function Avatar({ src, name, className = "" }) {
  const [failedSrc, setFailedSrc] = useState("");
  const showImage = Boolean(src) && failedSrc !== src;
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
          src={src}
          alt=""
          className="w-full h-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span aria-hidden="true">{initial}</span>
      )}
    </div>
  );
}
