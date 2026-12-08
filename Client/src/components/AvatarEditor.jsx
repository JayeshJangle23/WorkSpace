import { useEffect, useState } from "react";
import { Image as ImageIcon, Upload, X } from "lucide-react";
import Avatar from "./Avatar";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

export default function AvatarEditor({
  name,
  value,
  onChange,
  file,
  onFileChange,
}) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [fileError, setFileError] = useState("");

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const handleFileChange = (event) => {
    const selected = event.target.files?.[0] || null;
    event.target.value = "";
    if (selected && !ACCEPTED_TYPES.includes(selected.type)) {
      setFileError("Choose a JPEG, PNG, GIF, or WebP image.");
      onFileChange(null);
      setPreviewUrl("");
      return;
    }
    if (selected && selected.size > MAX_FILE_SIZE) {
      setFileError("Image must be 5 MB or smaller.");
      onFileChange(null);
      setPreviewUrl("");
      return;
    }
    setFileError("");
    onFileChange(selected);
    setPreviewUrl(selected ? URL.createObjectURL(selected) : "");
  };

  const clearAvatar = () => {
    setFileError("");
    onFileChange(null);
    onChange("");
    setPreviewUrl("");
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar
          src={previewUrl || value}
          name={name}
          className="w-16 h-16 text-xl"
        />
        <div className="min-w-0">
          <strong className="block text-token text-sm truncate">
            {file?.name || name || "Profile photo"}
          </strong>
          <small className="text-muted text-xs">
            Optional · JPEG, PNG, GIF, or WebP · Max 5 MB
          </small>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-bold" style={{ color: "var(--text-2)" }}>
          Image URL
        </label>
        <input
          className="field"
          type="url"
          maxLength={2048}
          placeholder="https://example.com/my-photo.jpg"
          value={value || ""}
          onChange={(event) => {
            setFileError("");
            onFileChange(null);
            setPreviewUrl("");
            onChange(event.target.value);
          }}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <label className="btn-secondary text-xs cursor-pointer">
          <Upload size={14} />
          Choose image
          <input
            type="file"
            className="hidden"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={handleFileChange}
          />
        </label>
        {(value || file) && (
          <button
            className="btn-secondary text-xs"
            type="button"
            onClick={clearAvatar}
          >
            <X size={14} />
            Remove image
          </button>
        )}
        {!value && !file && (
          <span className="text-muted text-xs flex items-center gap-1">
            <ImageIcon size={13} /> No image selected
          </span>
        )}
      </div>
      {fileError && (
        <p className="text-xs m-0" style={{ color: "var(--danger)" }}>
          {fileError}
        </p>
      )}
    </div>
  );
}
