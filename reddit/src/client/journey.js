// Keep telemetry ordered even on fast solves, without blocking input or saves.
export function mazeJourney(client) {
  let pending = Promise.resolve();
  let started = false,
    hitWall = false,
    finished = false,
    milestone = 0;
  function send(event) {
    pending = pending
      .then(event)
      .catch((error) => console.warn("Maze analytics", error));
    return pending;
  }
  return {
    ready: () => send(() => client.appReady()),
    move({ hit, routeProgress }) {
      if (finished) return;
      if (!started) {
        started = true;
        send(() => client.startJourney());
      }
      if (hit && !hitWall) {
        hitWall = true;
        send(() => client.interaction({ action: "first_wall_hit" }));
      }
      const progress = Math.floor(routeProgress * 4) / 4;
      if (progress > milestone) {
        milestone = progress;
        send(() => client.progress({ progress, action: "maze_route" }));
      }
    },
    win(score) {
      if (!started || finished) return;
      finished = true;
      return send(() =>
        client.endJourney({ complete: true, game: { win: true, score } }),
      );
    },
  };
}
