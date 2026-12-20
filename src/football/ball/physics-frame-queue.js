// node-haxball 2.3.1 schedules runAfterGameTick via a microtask. During
// catch-up the next onGameTick (before native physics) can arrive first.
// Either boundary may commit the previous step, never both.
function createPhysicsFrameQueue(runAfterGameTick) {
  const pending = new Set();
  function afterStep(callback) {
    function once() {
      if (pending.delete(once)) callback();
    }
    pending.add(once);
    runAfterGameTick(once);
  }
  function flush() {
    // Include dependent writes, e.g. curve gravity after a penalty release.
    for (const commit of pending) commit();
  }
  return { afterStep, flush };
}

module.exports = { createPhysicsFrameQueue };
