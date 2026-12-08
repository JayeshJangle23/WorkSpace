const createLocalJobLock = () => {
  let locked = false;

  return async (run) => {
    if (locked) return { acquired: false, value: undefined };
    locked = true;
    try {
      return { acquired: true, value: await run() };
    } finally {
      locked = false;
    }
  };
};

module.exports = { createLocalJobLock };
