import {
  day,
  empty,
  icons,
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
  const k = await db.get("post:" + postId),
    post = k && (await read(db, k));
  if (!post) throw Error("Post is being prepared. Please reopen it shortly.");
  if (route === "scores")
    return standings(
      db,
      user,
      today,
      data.period,
      Math.max(0, Number(data.offset) | 0),
    );
  const run = (await read(db, runKey(postId, user))) || empty();
  const profile = "profile:" + user;
  if (route === "state")
    return {
      post,
      today,
      user,
      name: ctx.username,
      current: (await read(db, todayKey(today)))?.url,
      run,
      profile: user ? await read(db, profile) : null,
      shared: !!(await db.get("shared:" + postId + ":" + user)),
    };
  if (!user) throw Error("Sign in to save a run.");
  if (route === "profile") {
    const { owned, active, remaining, pending, cleared } = data;
    if (
      !Array.isArray(owned) ||
      owned.length > 6 ||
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
  if (
    route === "share" &&
    run.won &&
    run.ranked &&
    data.text === share(post, run)
  )
    return reply(db, reddit, post, user, data.text);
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
