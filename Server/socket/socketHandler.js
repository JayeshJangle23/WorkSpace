const prisma = require("../config/db");
const socketAuth = require("../middleware/socketAuth");
const { redis, isRedisReady, cacheDel, KEYS } = require("../config/redis");
const { createLocalSocketPresence } = require("../utils/localSocketPresence");
const {
  isPlainObject,
  validateAllowedKeys,
  validateId,
  validateString,
} = require("../utils/inputValidation");

const onlineKey = (userId) => `online:sockets:${userId}`;
const ONLINE_TTL = 24 * 60 * 60; 
const localPresence = createLocalSocketPresence();

const addSocket = async (userId, socketId) => {
  if (isRedisReady()) {
    try {
      await redis.sadd(onlineKey(userId), socketId);
      await redis.expire(onlineKey(userId), ONLINE_TTL);
      return await redis.scard(onlineKey(userId));
    } catch (error) {
      console.warn("Redis presence unavailable; using local presence:", error.message);
    }
  }
  return localPresence.add(userId, socketId);
};

const removeSocket = async (userId, socketId) => {
  if (localPresence.contains(userId, socketId)) {
    return localPresence.remove(userId, socketId);
  }
  if (isRedisReady()) {
    try {
      await redis.srem(onlineKey(userId), socketId);
      return await redis.scard(onlineKey(userId));
    } catch (error) {
      console.warn("Redis presence unavailable; using local presence:", error.message);
    }
  }
  return localPresence.remove(userId, socketId);
};

module.exports = (io) => {
  io.use(socketAuth);

  io.on("connection", async (socket) => {
    const userId = socket.user.id;

    socket.join(`user:${userId}`);

    let socketCount = 0;
    try {
      socketCount = await addSocket(userId, socket.id);
    } catch (error) {
      console.error("Socket presence tracking failed:", error);
    }

    if (socketCount === 1) {
      socket.broadcast.emit("user:online", { userId });

      await prisma.user
        .update({
          where: { id: userId },
          data: { lastSeenAt: null },
        })
        .catch(() => {});
    }

    socket.on("conversation:join", async (payload, callback) => {
      try {
        const validationError = !isPlainObject(payload)
          ? "Invalid request"
          : validateAllowedKeys(payload, ["conversationId"]) ||
            validateId(payload.conversationId, "Conversation ID");
        if (validationError) {
          return callback?.({ success: false, message: validationError });
        }
        const { conversationId } = payload;
        const member = await prisma.conversationMember.findUnique({
          where: {
            conversationId_userId: { conversationId, userId },
          },
        });
        if (!member) {
          return callback?.({
            success: false,
            message: "You are not a member of this conversation",
          });
        }
        await socket.join(`conversation:${conversationId}`);
        callback?.({ success: true });
      } catch {
        callback?.({ success: false, message: "Failed to join conversation" });
      }
    });

    socket.on("conversation:leave", async (payload) => {
      if (
        !isPlainObject(payload) ||
        validateAllowedKeys(payload, ["conversationId"]) ||
        validateId(payload.conversationId, "Conversation ID")
      ) return;
      try {
        await socket.leave(`conversation:${payload.conversationId}`);
      } catch (error) {
        console.error("Could not leave conversation room:", error.message);
      }
    });

    socket.on("message:send", async (payload, callback) => {
      try {
        const validationError = !isPlainObject(payload)
          ? "Invalid request"
          : validateAllowedKeys(payload, ["conversationId", "content"]) ||
            validateId(payload.conversationId, "Conversation ID") ||
            validateString(payload.content, "Message", {
              required: true,
              minLength: 1,
              maxLength: 5000,
            });
        if (validationError) {
          return callback?.({ success: false, message: validationError });
        }
        const { conversationId, content } = payload;

        const conversation = await prisma.conversation.findFirst({
          where: {
            id: conversationId,
            members: { some: { userId } },
          },
          select: { id: true, type: true },
        });

        if (!conversation) {
          return callback?.({
            success: false,
            message: "Conversation not found or access denied",
          });
        }

        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId } },
        });
        if (!member) {
          return callback?.({
            success: false,
            message: "You are not a member of this conversation",
          });
        }

        const message = await prisma.$transaction(async (tx) => {
          const created = await tx.message.create({
            data: {
              conversationId,
              senderId: userId,
              content: content.trim(),
            },
            include: {
              sender: {
                select: { id: true, fullName: true, avatarUrl: true },
              },
            },
          });
          await tx.conversation.update({
            where: { id: conversationId },
            data: { updatedAt: new Date() },
          });
          await tx.messageReadReceipt.create({
            data: { messageId: created.id, userId },
          });
          return created;
        });

        await cacheDel(KEYS.conversationMessages(conversationId));

        io.to(`conversation:${conversationId}`).emit("message:new", {
          ...message,
          conversationId,
        });

        const otherMembers = await prisma.conversationMember.findMany({
          where: {
            conversationId,
            userId: { not: userId },
          },
          select: { userId: true },
        });
        for (const m of otherMembers) {
          io.to(`user:${m.userId}`).emit("conversation:updated", {
            conversationId,
            message,
          });
        }

        callback?.({ success: true, message });
      } catch (error) {
        console.error("Message error:", error);
        callback?.({ success: false, message: "Failed to send message" });
      }
    });

    socket.on("typing:start", async (payload) => {
      if (
        !isPlainObject(payload) ||
        validateAllowedKeys(payload, ["conversationId"]) ||
        validateId(payload.conversationId, "Conversation ID")
      ) return;
      try {
        const { conversationId } = payload;
        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId } },
        });
        if (!member) return;
        socket
          .to(`conversation:${conversationId}`)
          .emit("typing:start", { conversationId, userId });
      } catch (error) {
        console.error("Typing notification failed:", error.message);
      }
    });

    socket.on("typing:stop", async (payload) => {
      if (
        !isPlainObject(payload) ||
        validateAllowedKeys(payload, ["conversationId"]) ||
        validateId(payload.conversationId, "Conversation ID")
      ) return;
      try {
        const { conversationId } = payload;
        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId } },
        });
        if (!member) return;
        socket
          .to(`conversation:${conversationId}`)
          .emit("typing:stop", { conversationId, userId });
      } catch (error) {
        console.error("Typing notification failed:", error.message);
      }
    });

    socket.on("message:read", async (payload, callback) => {
      try {
        const validationError = !isPlainObject(payload)
          ? "Invalid request"
          : validateAllowedKeys(payload, ["conversationId"]) ||
            validateId(payload.conversationId, "Conversation ID");
        if (validationError) {
          return callback?.({ success: false, message: validationError });
        }
        const { conversationId } = payload;
        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId } },
        });
        if (!member) {
          return callback?.({
            success: false,
            message: "Not a conversation member",
          });
        }

        await prisma.$transaction(async (tx) => {
          await tx.conversationMember.update({
            where: { id: member.id },
            data: { lastReadAt: new Date() },
          });
          const unread = await tx.message.findMany({
            where: {
              conversationId,
              senderId: { not: userId },
              deletedAt: null,
              readReceipts: { none: { userId } },
            },
            select: { id: true },
          });
          if (unread.length) {
            await tx.messageReadReceipt.createMany({
              data: unread.map((msg) => ({ messageId: msg.id, userId })),
              skipDuplicates: true,
            });
          }
        });

        await cacheDel(KEYS.conversationMessages(conversationId));

        io.to(`conversation:${conversationId}`).emit("message:read", {
          conversationId,
          userId,
          readAt: new Date(),
        });

        callback?.({ success: true });
      } catch {
        callback?.({ success: false, message: "Failed to mark messages as read" });
      }
    });

    socket.on("disconnect", async () => {
      const remaining = await removeSocket(userId, socket.id);

      if (remaining === 0) {
        
        await prisma.user
          .update({
            where: { id: userId },
            data: { lastSeenAt: new Date() },
          })
          .catch(() => {});

        socket.broadcast.emit("user:offline", {
          userId,
          lastSeenAt: new Date(),
        });
      }

      console.log("User disconnected:", userId);
    });
  });
};
