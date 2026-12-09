import {
  createMaze,
  directions,
  difficultyFor,
} from "../../../game/src/maze.js";
export const day = (date = new Date()) => date.toISOString().slice(0, 10);
export function periods(date) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return {
    day: "day:" + date,
    week: "week:" + day(d),
    month: "month:" + date.slice(0, 7),
    shame: "unfinished:" + date,
  };
}
export const icons = {
  classic: "👻",
  cat: "🐈",
  dog: "🐕",
  sine: "🐸",
  square: "🐌",
  whistle: "🐦",
  bee: "🐝",
  fish: "🐟",
  robot: "🤖",
  bat: "🦇",
  goat: "🐐",
  crab: "🦀",
};
export function par(seed) {
  const steps = createMaze(8, 8, seed).solution.length - 1;
  return { EASY: 10, MED: 30, HARD: 50 }[difficultyFor(steps)];
}
export const points = (tries, target) => Math.max(1, target - tries);
export const empty = () => ({ rev: 0, tries: 0, path: [], won: false });
export function advance(seed, previous, input) {
  if (previous.last === input.id && input.id) return previous;
  if (previous.won || input.rev !== previous.rev)
    throw new Error("Run changed. Reopen the maze to sync.");
  if (
    !/^[a-z0-9-]{8,64}$/i.test(input.id) ||
    !Array.isArray(input.moves) ||
    !input.moves.length ||
    input.moves.length > 128 ||
    !Object.hasOwn(icons, input.player)
  )
    throw Error("Invalid move batch");
  const maze = createMaze(8, 8, seed),
    r = {
      ...previous,
      path: [...previous.path],
      tries: previous.tries || 1,
      last: input.id,
      player: input.player,
    };
  let cell = r.cell ?? maze.start;
  for (const dir of input.moves) {
    if (r.won || !Number.isInteger(dir) || dir < 0 || dir > 3)
      throw Error("Invalid move");
    if (maze.walls[cell] & (1 << dir)) {
      r.tries++;
      cell = maze.start;
      r.path = [];
    } else {
      const [x, y] = directions[dir];
      cell += x + 8 * y;
      r.path.push(dir);
      r.won = cell === maze.finish;
    }
    r.rev++;
  }
  return { ...r, cell };
}
// Older bonus posts stored the daily counter in number, so identify them by seed.
export const mazeNumber = (post) =>
  post.kind === "practice" ? post.seed : post.number;
export function share(post, r) {
  return (
    icons[r.player] +
    " I solved Invisible Maze #" +
    mazeNumber(post) +
    " in " +
    r.tries +
    (r.tries === 1 ? " try!" : " tries!")
  );
}
export function rank(rows, shame, daily = false) {
  const compare = shame
    ? (a, b) => b.tries - a.tries
    : daily
      ? (a, b) => a.tries - b.tries
      : (a, b) => b.points - a.points || a.tries - b.tries;
  rows.sort(compare);
  let rank = 0;
  return rows.map((r, i) => {
    if (!i || compare(r, rows[i - 1]) !== 0) rank = i + 1;
    return { ...r, rank };
  });
}
export const runKey = (post, user) => "run:" + post + ":" + user;
/** @param {typeof import("@devvit/web/server").redis} db */
export async function record(db, post, user, name, input, today) {
  const key = runKey(post.id, user),
    p = periods(today),
    ranked = post.kind === "daily" && post.date === today;
  for (let retry = 0; retry < 4; retry++) {
    const tx = await db.watch(key);
    const prev = JSON.parse((await db.get(key)) || "null") || empty();
    let r;
    try {
      r = advance(post.seed, prev, input);
    } catch (e) {
      await tx.unwatch();
      throw e;
    }
    if (r === prev) {
      await tx.unwatch();
      return r;
    }
    r.ranked = ranked;
    const boards = ranked && r.won ? [p.day, p.week, p.month] : [];
    const totals = await Promise.all(
      boards.map(async (b) =>
        JSON.parse((await db.hGet(b + ":rows", user)) || "{}"),
      ),
    );
    await tx.multi();
    await tx.set(key, JSON.stringify(r));
    const save = async (b, row) => {
      await tx.hSet(b + ":rows", {
        [user]: JSON.stringify({ ...row, name, icon: icons[r.player] }),
      });
      await tx.zAdd(b, { member: user, score: row.points ?? row.tries });
    };
    if (ranked && !r.won) await save(p.shame, { tries: r.tries });
    if (boards.length) {
      await tx.zRem(p.shame, [user]);
      await tx.hDel(p.shame, [user]);
      const earned = points(r.tries, par(post.seed));
      for (const [i, b] of boards.entries()) {
        const t = totals[i];
        await save(b, {
          points: (t.points || 0) + earned,
          tries: (t.tries || 0) + r.tries,
          games: (t.games || 0) + 1,
        });
      }
    }
    if ((await tx.exec()).length) return r;
  }
  throw Error("Busy. Please retry.");
}
/** @param {typeof import("@devvit/web/server").redis} db */
export async function standings(db, user, date, period, offset, samples = []) {
  await migrateLaunchScores(db);
  const b = periods(date)[period];
  if (typeof b !== "string") throw Error("Invalid period");
  const members = await db.zRange(b, 0, -1, { by: "rank" });
  const rows = [...samples];
  for (let i = 0; i < members.length; i += 200) {
    const ids = members.slice(i, i + 200).map((m) => m.member);
    const values = await db.hMGet(b + ":rows", ids);
    values.forEach((v, j) => {
      if (v) rows.push({ ...JSON.parse(v), me: ids[j] === user });
    });
  }
  const ordered = rank(rows, period === "shame", period === "day");
  return {
    rows: ordered.slice(offset, offset + 25),
    me: ordered.find((r) => r.me),
    total: ordered.length,
  };
}
// Only the first playtest day used the original scoring. Apply each difference
// once across all three boards, preserving subsequent games and saved runs.
/** @param {typeof import("@devvit/web/server").redis} db */
async function migrateLaunchScores(db) {
  const date = "2026-12-07",
    marker = "migration:par:v1";
  if (await db.get(marker)) return;
  const post = JSON.parse((await db.get("daily:" + date)) || "null");
  const { day, week, month } = periods(date);
  if (post) {
    const target = par(post.seed);
    for (const { member } of await db.zRange(day, 0, -1, { by: "rank" })) {
      const boards = [day, week, month];
      const tx = await db.watch(...boards.map((b) => b + ":rows"));
      const rows = await Promise.all(
        boards.map(async (b) =>
          JSON.parse((await db.hGet(b + ":rows", member)) || "null"),
        ),
      );
      const delta = rows[0]
        ? points(rows[0].tries, target) - rows[0].points
        : 0;
      if (!delta) {
        await tx.unwatch();
        continue;
      }
      await tx.multi();
      for (const [i, row] of rows.entries()) {
        if (!row) continue;
        row.points += delta;
        await tx.hSet(boards[i] + ":rows", { [member]: JSON.stringify(row) });
        await tx.zAdd(boards[i], { member, score: row.points });
      }
      if (!(await tx.exec()).length)
        throw Error("Scores changed. Refresh rankings.");
    }
  }
  await db.set(marker, "done");
}
