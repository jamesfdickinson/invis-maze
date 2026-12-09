import {
  day,
  empty,
  icons,
  par,
  points,
  record,
  runKey,
  share,
  standings,
} from "./rules.js";
import { ensurePost, read, reply, todayKey } from "./posts.js";
/** @param {typeof import("@devvit/web/server").redis} db
 * @param {typeof import("@devvit/web/server").reddit} reddit */
export async function api(db, reddit, ctx, route, data = {}) {
  const today = day(),
    user = ctx.userId,
    postId = ctx.postId;
  const profile = "profile:" + user;
  const shareKey = "shared:" + postId + ":" + user;
  if (route === "state") {
    // Only the post lookup depends on the first batch. A playable maze does
    // not need the pinned board's daily link or an unfinished run's receipt.
    const [key, saved, player] = await db.mGet([
      "post:" + postId,
      ...(user ? [runKey(postId, user), profile] : []),
    ]);
    if (!key) throw Error("Post is being prepared. Please reopen it shortly.");
    const run = saved ? JSON.parse(saved) : empty();
    const [post, current, shared] = await Promise.all([
      read(db, key),
      key === "board" ? read(db, todayKey(today)) : null,
      user && run.won ? db.get(shareKey) : null,
    ]);
    if (!post) throw Error("Post is being prepared. Please reopen it shortly.");
    return {
      post,
      today,
      user,
      name: ctx.username,
      community: ctx.subredditName,
      current: current?.url,
      run,
      profile: player ? JSON.parse(player) : null,
      shared: !!shared,
    };
  }
  const k = await db.get("post:" + postId),
    post = k && (await read(db, k));
  if (!post) throw Error("Post is being prepared. Please reopen it shortly.");
  if (route === "scores") {
    const archivedDate =
      data.period === "day" && post.kind === "daily" && post.date < today
        ? post.date
        : null;
    const date = archivedDate || today;
    const samples = [];
    if (
      ctx.subredditName?.toLowerCase() === "invisiblemazedev" &&
      data.period !== "shame"
    ) {
      const daily = await read(db, todayKey(date));
      const target = daily ? par(daily.seed) : 10;
      const names = [
        "fernloop",
        "OtterByNight",
        "maple_73",
        "lostmykeys",
        "PikaPebble",
        "westcoastjay",
        "tinyturn",
        "oliveorbit",
        "MossyBoots",
        "zigzag_42",
      ];
      for (const [i, name] of names.entries()) {
        const tries = [2, 3, 4, 5, 5, 7, 8, 10, 13, 16][i];
        samples.push({
          simulated: true,
          name,
          icon: Object.values(icons)[i],
          tries,
          points: points(tries, target),
          games: 1,
          me: false,
        });
      }
    }
    const scores = await standings(
      db,
      user,
      date,
      data.period,
      Math.max(0, Number(data.offset) | 0),
      samples,
    );
    return { ...scores, archivedDate, simulated: samples.length > 0 };
  }
  if (!user) throw Error("Sign in to save a run.");
  if (route === "profile") {
    const { owned, active, remaining, pending, cleared } = data;
    if (
      !Array.isArray(owned) ||
      owned.length > Object.keys(icons).length ||
      !owned.includes("classic") ||
      !owned.includes(active) ||
      owned.some((x) => !Object.hasOwn(icons, x)) ||
      !Number.isInteger(remaining) ||
      remaining < 1 ||
      remaining > 5
    )
      throw Error("Invalid player");
    await db.set(
      profile,
      JSON.stringify({
        owned,
        active,
        remaining,
        pending: !!pending,
        cleared: !!cleared,
      }),
    );
    return {};
  }
  if (post.kind === "board") throw Error("Open a maze first.");
  if (route === "moves")
    return record(
      db,
      post,
      user,
      ctx.username || (await reddit.getCurrentUsername()) || "Player",
      data,
      today,
    );
  if (route === "share") {
    const run = await read(db, runKey(postId, user));
    if (run?.won && data.text === share(post, run))
      return reply(db, reddit, post, user, data.text);
  }
  throw Error("Action unavailable.");
}
/** @param {typeof import("@devvit/web/server").redis} db
 * @param {typeof import("@devvit/web/server").reddit} reddit */
export async function internal(db, reddit, sub, action) {
  const auto = ["schedule", "install"].includes(action);
  if (!auto && !["board", "daily", "practice"].includes(action))
    throw Error("Unknown action");
  const post = await ensurePost(db, reddit, sub, auto ? "daily" : action);
  if (action === "install") await ensurePost(db, reddit, sub, "board");
  return auto
    ? {}
    : {
        navigateTo: post.url,
        showToast: { text: post.title, appearance: "success" },
      };
}
