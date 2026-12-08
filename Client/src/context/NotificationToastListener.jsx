import { useEffect, useRef } from "react";
import { useSocket } from "./SocketContext";
import { useToast } from "./useToast";

export default function NotificationToastListener() {
  const { socket, connected } = useSocket();
  const toast = useToast();
  const seenIds = useRef(new Set());

  useEffect(() => {
    if (!socket || !connected) return undefined;

    const handleNotification = (notification) => {
      if (notification?.id) {
        if (seenIds.current.has(notification.id)) return;
        seenIds.current.add(notification.id);
        if (seenIds.current.size > 100) {
          const oldestId = seenIds.current.values().next().value;
          seenIds.current.delete(oldestId);
        }
      }

      const title = notification?.title || "New notification";
      const body = notification?.body;
      toast.info(body ? `${title}: ${body}` : title);
    };

    socket.on("notification:new", handleNotification);
    return () => socket.off("notification:new", handleNotification);
  }, [connected, socket, toast]);

  return null;
}
