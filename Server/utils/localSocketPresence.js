const createLocalSocketPresence = () => {
  const socketsByUser = new Map();
  const localSocketIds = new Set();

  const add = (userId, socketId) => {
    const userSockets = socketsByUser.get(userId) || new Set();
    userSockets.add(socketId);
    socketsByUser.set(userId, userSockets);
    localSocketIds.add(`${userId}:${socketId}`);
    return userSockets.size;
  };

  const remove = (userId, socketId) => {
    const userSockets = socketsByUser.get(userId);
    if (!userSockets) return 0;
    userSockets.delete(socketId);
    localSocketIds.delete(`${userId}:${socketId}`);
    if (userSockets.size === 0) socketsByUser.delete(userId);
    return userSockets.size;
  };

  const contains = (userId, socketId) =>
    localSocketIds.has(`${userId}:${socketId}`);

  return { add, remove, contains };
};

module.exports = { createLocalSocketPresence };
