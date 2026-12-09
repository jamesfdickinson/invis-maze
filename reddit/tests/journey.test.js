import test from "node:test";
import assert from "node:assert/strict";
import { mazeJourney } from "../src/client/journey.js";

test("loading a maze is not a play, and a restored result is not another win", async () => {
  const events = [];
  const journey = mazeJourney({
    appReady: () => events.push("ready"),
    endJourney: () => events.push("end"),
  });
  await journey.ready();
  await journey.win(8);
  assert.deepEqual(events, ["ready"]);
});

test("rapid moves, wall resets and backtracking produce one ordered journey", async () => {
  const events = [];
  const journey = mazeJourney({
    startJourney: async () => {
      await Promise.resolve();
      events.push("start");
    },
    interaction: ({ action }) => events.push(action),
    progress: ({ progress }) => events.push(progress),
    endJourney: (result) => events.push(result),
  });
  for (const routeProgress of [0, 0.26, 0, 0.26, 0.5, 0.76, 1])
    journey.move({ hit: routeProgress === 0, routeProgress });
  await journey.win(8);
  await journey.win(8);
  assert.deepEqual(events, [
    "start",
    "first_wall_hit",
    0.25,
    0.5,
    0.75,
    1,
    { complete: true, game: { win: true, score: 8 } },
  ]);
});
