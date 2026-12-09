import test from "node:test";
import assert from "node:assert/strict";
import { memory, fakeReddit } from "./local.js";
import {
  periods,
  advance,
  empty,
  points,
  par,
  record,
  standings,
  rank,
  share,
} from "../src/server/rules.js";
import {
  archiveDay,
  queueWeek,
  dailySeed,
  ensurePost,
  reply,
} from "../src/server/posts.js";
import { api, internal } from "../src/server/api.js";
import { createMaze, difficultyFor } from "../../game/src/maze.js";
const date = "2026-12-07",
  post = { id: "t3_1", kind: "daily", seed: 42, date, number: 1 };
test("moderator archive skips existing dates, preserves launch numbering and tolerates retries", async () => {
  const db = memory(),
    rd = fakeReddit(),
    jobs = [];
  const scheduler = { runJob: (job) => jobs.push(job) };
  const now = new Date("2024-01-04T00:01:00Z");
  await ensurePost(db, rd, "dev", "daily", "2024-01-02");
  await queueWeek(db, scheduler, now);
  assert.deepEqual(
    jobs.map((j) => j.data.date),
    [
      "2023-12-28",
      "2023-12-29",
      "2023-12-30",
      "2023-12-31",
      "2024-01-01",
      "2024-01-03",
    ],
  );
  for (const job of [...jobs, jobs[0]]) {
    assert.equal(job.name, "archive");
    await archiveDay(db, rd, "dev", job.data.date);
  }
  await queueWeek(db, scheduler, now);
  assert.equal(jobs.length, 6);
  assert.equal(rd.posts.length, 7);
  assert.equal(rd.comments.length, 7);
  assert.ok(rd.comments.every((c) => c.stickied));
  assert.match(rd.posts[1].title, /#20231228/);
  assert.match(rd.posts.at(-1).title, /#2 •/);
  assert.equal(
    (await ensurePost(db, rd, "dev", "daily", "2024-01-04")).number,
    3,
  );
  await assert.rejects(archiveDay(db, rd, "dev", "2999-01-01"));
});
test("opening a maze batches saved progress and skips unrelated reads", async () => {
  const db = memory(),
    rd = fakeReddit();
  const daily = await ensurePost(db, rd, "dev", "daily", date);
  const ctx = { postId: daily.id, userId: "u" };
  const calls = [];
  for (const method of ["get", "mGet"]) {
    const original = db[method];
    db[method] = (key) => {
      calls.push(key);
      return original(key);
    };
  }
  const result = await api(db, rd, ctx, "state");
  assert.equal(result.post.id, daily.id);
  assert.equal(result.shared, false);
  assert.deepEqual(calls, [
    ["post:" + daily.id, "run:" + daily.id + ":u", "profile:u"],
    "daily:" + date,
  ]);
});
test("daily difficulty rotates without changing the standalone generator", () => {
  assert.deepEqual(
    [1, 2, 3, 4].map((n) =>
      difficultyFor(createMaze(8, 8, dailySeed(n, 42)).solution.length - 1),
    ),
    ["EASY", "MED", "HARD", "EASY"],
  );
});
test("scheduled retries reuse the installed daily and profiles follow the account", async () => {
  const db = memory(),
    rd = fakeReddit();
  await internal(db, rd, "dev", "install");
  await internal(db, rd, "dev", "schedule");
  assert.equal(rd.posts.length, 2);
  const ctx = { postId: rd.posts[0].id, userId: "u", username: "Player" };
  const profile = {
    owned: ["classic", "cat"],
    active: "cat",
    remaining: 2,
    pending: false,
    cleared: true,
  };
  await api(db, rd, ctx, "profile", profile);
  assert.deepEqual(
    (await api(db, rd, { ...ctx, postId: rd.posts[1].id }, "state")).profile,
    profile,
  );
  assert.equal(
    (await api(db, rd, { ...ctx, userId: "other" }, "state")).profile,
    null,
  );
  await assert.rejects(api(db, rd, ctx, "share", { text: "invented result" }));
  await assert.rejects(
    api(db, rd, { postId: ctx.postId }, "moves", batch([3])),
  );
  assert.equal(rd.comments.length, 1);
});
test("pagination retains personal rank outside the visible page", async () => {
  const db = memory();
  for (let i = 0; i < 28; i++)
    await record(
      db,
      post,
      String(i),
      "Player " + i,
      batch(Array(i + 1).fill(3)),
      date,
    );
  const first = await standings(db, "0", date, "shame", 0);
  assert.equal(first.rows.length, 25);
  assert.equal(first.me.rank, 28);
  const last = await standings(db, "0", date, "shame", 25);
  assert.equal(last.rows.length, 3);
  assert.equal(last.rows.at(-1).me, true);
});
const path = createMaze(8, 8, 42)
  .solution.map((v, i, a) => [-8, 1, 8, -1].indexOf(v - a[i - 1]))
  .slice(1);
const batch = (moves, rev = 0) => ({
  id: crypto.randomUUID(),
  player: "cat",
  moves,
  rev,
});
test("old daily posts retain their winners and test scores stay in the dev subreddit", async () => {
  const db = memory(),
    rd = fakeReddit();
  const old = { ...post, date: "2020-01-02" };
  await db.set("post:" + old.id, "daily:" + old.date);
  await db.set("daily:" + old.date, JSON.stringify(old));
  await record(db, old, "u", "Player", batch(path), old.date);
  const scores = (subredditName, period = "day") =>
    api(db, rd, { postId: old.id, userId: "u", subredditName }, "scores", {
      period,
    });
  const dev = await scores("InvisibleMazeDev");
  assert.equal(dev.archivedDate, old.date);
  assert.equal(dev.total, 11);
  assert.equal(dev.me.name, "Player");
  assert.equal((await scores("InvisibleMazeDev", "shame")).total, 0);
  const live = await scores("InvisibleMaze");
  assert.equal(live.total, 1);
  assert.equal(live.me.rank, 1);
  assert.equal(live.simulated, false);
});
test("server validates the path, counts collisions, rejects stale and invalid inputs", () => {
  const r = advance(42, empty(), batch([3, ...path.slice(0, 3)]));
  assert.equal(r.tries, 2);
  assert.equal(r.won, false);
  assert.deepEqual(r.path, path.slice(0, 3));
  assert.throws(() => advance(42, r, batch(path)));
  assert.throws(() => advance(42, r, batch([9], 4)));
  assert.equal(advance(42, r, batch(path.slice(3), 4)).won, true);
  assert.deepEqual(
    [1, 2, 3].map((n) => points(3, par(dailySeed(n, 42)))),
    [7, 27, 47],
  );
  assert.equal(points(99, 10), 1);
});
test("unfinished today only, exactly one finish, totals and rollover", async () => {
  const db = memory(),
    send = (p, b, d = date) => record(db, p, "u", "Player", b, d),
    list = (period, d = date) => standings(db, "u", d, period, 0);
  assert.equal((await list("shame")).total, 0);
  const collision = batch([3, 3]);
  await Promise.all([send(post, collision), send(post, collision)]);
  assert.equal((await list("shame")).me.tries, 3);
  const win = batch(path, 2);
  await send(post, win);
  await send(post, win);
  assert.equal((await list("shame")).total, 0);
  assert.equal((await list("day")).me.points, 7);
  const tomorrow = "2026-12-08";
  await send({ ...post, id: "next", date: tomorrow }, batch(path), tomorrow);
  await send({ ...post, id: "old" }, batch(path), tomorrow);
  await send({ ...post, id: "bonus", kind: "practice" }, batch(path));
  for (const p of ["week", "month"])
    assert.equal((await list(p)).me.points, 16);
  assert.equal((await list("day", tomorrow)).me.points, 9);
  assert.equal(periods("2027-01-03").week, "week:2026-12-28");
  assert.equal(periods("2027-01-03").month, "month:2027-01");
});
test("ties share ranks and fewer tries break point ties", () => {
  assert.deepEqual(
    rank(
      [5, 2, 2].map((tries) => ({ points: 1, tries })),
      false,
    ).map((x) => x.rank),
    [1, 1, 3],
  );
  assert.equal(rank([{ tries: 1 }, { tries: 27 }], true)[0].tries, 27);
});
test("numbered posts use their game number as the map seed and leave daily numbering alone", async () => {
  const db = memory(),
    rd = fakeReddit();
  const make = () => ensurePost(db, rd, "dev", "practice", date);
  const posts = await Promise.all([make(), make()]);
  assert.deepEqual(posts.map((p) => p.number).sort(), [10001, 10002]);
  for (const p of posts) {
    assert.equal(rd.getPostById(p.id).title, "Invisible Maze #" + p.number);
    const saved = await api(db, rd, { postId: p.id }, "state");
    assert.equal(saved.post.seed, p.number);
    assert.equal(saved.post.kind, "practice");
  }
  const daily = await ensurePost(db, rd, "dev", "daily", date);
  assert.equal(daily.number, 1);
});
test("scheduler and moderator recovery share one post and sticky, sharing is opt-in and deduplicated", async () => {
  const db = memory(),
    rd = fakeReddit(),
    make = (k) => ensurePost(db, rd, "dev", k, date);
  const p = await make("daily");
  await make("daily");
  await make("board");
  await make("board");
  await make("practice");
  assert.equal(rd.posts.length, 3);
  assert.ok(rd.posts[1].stickied);
  assert.equal(rd.comments.length, 1);
  assert.ok(rd.comments[0].stickied);
  const text = share(p, { player: "cat", tries: 2 });
  assert.equal(text, "🐈 I solved Invisible Maze #1 in 2 tries!");
  await reply(db, rd, p, "u", text);
  await assert.rejects(reply(db, rd, p, "u", text));
  assert.equal(rd.comments[1].parent, p.thread);
  assert.equal(rd.comments[1].runAs, "USER");
});
test("launch scores are adjusted once and preserve subsequent wins", async () => {
  const db = memory(),
    p = periods(date);
  db.set("daily:" + date, JSON.stringify(post));
  for (const b of [p.day, p.week, p.month]) {
    const daily = b === p.day,
      points = daily ? 98 : 125;
    db.hSet(b + ":rows", {
      u: JSON.stringify({ points, tries: daily ? 3 : 6, games: daily ? 1 : 2 }),
    });
    db.zAdd(b, { member: "u", score: points });
  }
  for (const period of ["day", "week", "month", "day"]) {
    const { me } = await standings(db, "u", date, period, 0);
    assert.equal(me.points, period === "day" ? 7 : 34);
  }
});
