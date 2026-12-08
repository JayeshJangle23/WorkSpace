import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { ToastContext } from "./ToastContextBase";

const toastStyles = {
  success: {
    icon: CheckCircle2,
    color: "#16a34a",
  },
  error: {
    icon: AlertCircle,
    color: "#dc2626",
  },
  info: {
    icon: Info,
    color: "#2563eb",
  },
  warning: {
    icon: AlertCircle,
    color: "#d97706",
  },
};

function ToastItem({ item, onDismiss }) {
  const { icon: Icon, color } = toastStyles[item.type];

  useEffect(() => {
    if (item.duration <= 0) return undefined;
    const timer = window.setTimeout(() => onDismiss(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.duration, item.id, onDismiss]);

  return (
    <div
      className="flex items-start gap-3 rounded-xl border p-4 shadow-lg"
      role={item.type === "error" ? "alert" : "status"}
      aria-live={item.type === "error" ? "assertive" : "polite"}
      style={{
        background: "var(--surface)",
        borderColor: "var(--border)",
        color: "var(--text)",
      }}
    >
      <Icon
        aria-hidden="true"
        className="mt-0.5 shrink-0"
        size={19}
        style={{ color }}
      />
      <p className="m-0 flex-1 text-sm leading-5">{item.message}</p>
      <button
        type="button"
        className="btn-icon -mr-2 -mt-2 shrink-0"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(item.id)}
      >
        <X size={16} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);

  const dismiss = useCallback((id) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback((type, message, options = {}) => {
    const text = String(message ?? "").trim();
    if (!text) return;

    const item = {
      id: `${Date.now()}-${Math.random()}`,
      type,
      message: text,
      duration: options.duration ?? (type === "error" ? 7000 : 5000),
    };

    setItems((current) => [...current.slice(-3), item]);
  }, []);

  const toast = useMemo(
    () => ({
      success: (message, options) => showToast("success", message, options),
      error: (message, options) => showToast("error", message, options),
      info: (message, options) => showToast("info", message, options),
      warning: (message, options) => showToast("warning", message, options),
    }),
    [showToast],
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        className="fixed right-4 top-4 z-[200] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-3"
        role="region"
        aria-label="Notifications"
      >
        {items.map((item) => (
          <ToastItem key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
