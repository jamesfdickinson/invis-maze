import { randomUUID, randomBytes } from "node:crypto";
import { day } from "./rules.js";
import { createMaze, difficultyFor } from "../../../game/src/maze.js";
// Rotate short, medium and long routes using the same thresholds as the game.
// Keep the selected seed on the post so retries never change a published maze.
export function dailySeed(number, seed = randomBytes(4).readUInt32LE()) {
  const target = ["EASY", "MED", "HARD"][(number - 1) % 3];
  for (let i = 0; i < 256; i++) {
    const candidate = (seed + i) >>> 0;
    const steps = createMaze(8, 8, candidate).solution.length - 1;
    if (difficultyFor(steps) === target) return candidate;
  }
  return seed;
}
export const read = async (db, k) => JSON.parse((await db.get(k)) || "null");
export const todayKey = (date) => "daily:" + date;

// One job per date keeps Reddit post and comment writes outside the menu timeout.
export async function queueWeek(db, scheduler, now = new Date()) {
  const midnight = Date.parse(day(now));
  const dates = Array.from({ length: 7 }, (_, i) =>
    day(new Date(midnight - (7 - i) * 86400000)),
  );
  const posts = await Promise.all(
    dates.map((date) => read(db, todayKey(date))),
  );
  const missing = dates.filter((_, i) => !posts[i]?.thread);
  await Promise.all(
    missing.map((date, i) =>
      scheduler.runJob({
        name: "archive",
        data: { date },
        runAt: new Date(now.getTime() + (i + 1) * 30000),
      }),
    ),
  );
  return {
    showToast: {
      text: missing.length
        ? `Queued ${missing.length} of 7 mazes. Check the feed in a few minutes.`
        : "All seven daily mazes already exist.",
      appearance: "success",
    },
  };
}

export async function archiveDay(db, reddit, sub, date) {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    day(new Date(date)) !== date ||
    date >= day()
  )
    throw Error("Expected a past UTC date.");
  await db.set("firstDay", day(), { nx: true });
  await ensurePost(db, reddit, sub, "daily", date);
  return {};
}
/** @param {typeof import("@devvit/web/server").redis} db
 * @param {typeof import("@devvit/web/server").reddit} reddit */
export async function ensurePost(db, reddit, sub, kind, date = day()) {
  const key =
    kind === "daily"
      ? todayKey(date)
      : kind === "board"
        ? "board"
        : "practice:" + randomUUID();
  const lock = "lock:" + key;
  if (
    !(await db.set(lock, "busy", {
      nx: true,
      expiration: new Date(Date.now() + 90000),
    }))
  )
    throw Error("Already creating this post. Try again shortly.");
  try {
    let p = await read(db, key);
    if (!p) {
      const first = (await db.get("firstDay")) || date;
      await db.set("firstDay", first, { nx: true });
      const dailyNumber =
        1 + Math.round((Date.parse(date) - Date.parse(first)) / 86400000);
      // Keep numbered games separate from the daily sequence. The displayed
      // number is also the seed for the shared 8×8 maze generator.
      const number =
        kind === "practice"
          ? 10000 + (await db.incrBy("numberedGameCount", 1))
          : // Pre-launch dates have no daily number. Keep #1 and later intact.
            dailyNumber > 0
            ? dailyNumber
            : Number(date.replaceAll("-", ""));
      const title =
        kind === "board"
          ? "Invisible Maze • Leaderboards"
          : kind === "practice"
            ? "Invisible Maze #" + number
            : "Invisible Maze #" +
              number +
              " • " +
              new Date(date).toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                timeZone: "UTC",
              });
      p = {
        kind,
        date,
        number,
        title,
        seed:
          kind === "daily"
            ? dailySeed(number)
            : kind === "practice"
              ? number
              : randomBytes(4).readUInt32LE(),
        token: randomUUID(),
      };
      await db.set(key, JSON.stringify(p));
    } else if (!p.id) {
      const recent = await reddit
        .getNewPosts({ subredditName: sub, limit: 100 })
        .all();
      let found;
      for (const candidate of recent.filter((x) => x.title === p.title)) {
        if ((await candidate.getPostData())?.token === p.token) {
          found = candidate;
          break;
        }
      }
      if (found) {
        p.id = found.id;
        p.url = found.url;
      }
    }
    if (!p.id) {
      const post = await reddit.submitCustomPost({
        title: p.title,
        entry: kind === "board" ? "leaderboard" : "default",
        postData: { token: p.token },
      });
      p.id = post.id;
      p.url = post.url;
    }
    await db.set(key, JSON.stringify(p));
    await db.set("post:" + p.id, key);
    if (kind === "board") {
      const post = await reddit.getPostById(p.id);
      if (!post.stickied) await post.sticky();
    }
    if (kind === "daily") {
      const thread = p.thread
        ? await reddit.getCommentById(p.thread)
        : await reddit.submitComment({
            id: p.id,
            text:
              (date < day()
                ? "**Maze results for " + date + "**"
                : "**Today’s maze results**") +
              " 🏁\n\nShare your finish here using the game’s Share result button. Please keep solutions spoiler-free!",
            runAs: "APP",
          });
      p.thread = thread.id;
      await db.set(key, JSON.stringify(p));
      if (!thread.stickied) await thread.distinguish(true);
    }
    return p;
  } finally {
    await db.del(lock);
  }
}
/** @param {typeof import("@devvit/web/server").redis} db
 * @param {typeof import("@devvit/web/server").reddit} reddit */
export async function reply(db, reddit, post, user, text) {
  const parent = post.kind === "practice" ? post.id : post.thread;
  if (!parent) throw Error("Results thread unavailable.");
  const key = "shared:" + post.id + ":" + user;
  if (!(await db.set(key, "pending", { nx: true })))
    throw Error("Already shared or sending.");
  let reply;
  try {
    reply = await reddit.submitComment({
      id: parent,
      text,
      runAs: "USER",
    });
  } catch (e) {
    await db.del(key);
    throw e;
  }
  await db.set(key, reply.id);
  return { shared: true };
}
