import { useState } from "react";
import { Save } from "lucide-react";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import AvatarEditor from "./AvatarEditor";

export default function MyProfile() {
  const { user, checkAuth } = useAuth();
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || "");
  const [avatarFile, setAvatarFile] = useState(null);
  const [editorKey, setEditorKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const saveAvatar = async (event) => {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");

    try {
      if (avatarFile) {
        const formData = new FormData();
        formData.append("avatar", avatarFile);
        const response = await api.post("/users/me/avatar", formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        setAvatarUrl(response.data.user.avatarUrl || "");
      } else {
        await api.patch("/users/me/profile", { avatarUrl });
      }

      setAvatarFile(null);
      setEditorKey((key) => key + 1);
      await checkAuth();
      setMessage("Profile photo updated.");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to update your profile photo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card p-5 flex flex-col gap-4">
      <div>
        <h3 className="text-token text-base font-bold m-0">My Profile</h3>
        <p className="text-muted text-xs mt-1">
          Add a photo using an image URL or upload one from your device.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <strong className="text-token text-sm">{user?.fullName}</strong>
        <span className="text-muted text-xs">{user?.email}</span>
      </div>
      <form className="flex flex-col gap-4" onSubmit={saveAvatar}>
        <AvatarEditor
          key={editorKey}
          name={user?.fullName}
          value={avatarUrl}
          onChange={setAvatarUrl}
          file={avatarFile}
          onFileChange={setAvatarFile}
        />
        {error && (
          <p className="text-xs m-0" style={{ color: "var(--danger)" }}>{error}</p>
        )}
        {message && (
          <p className="text-xs m-0" style={{ color: "var(--success)" }}>{message}</p>
        )}
        <button className="btn-primary self-start" type="submit" disabled={saving}>
          <Save size={15} /> {saving ? "Saving…" : "Save profile photo"}
        </button>
      </form>
    </section>
  );
}
