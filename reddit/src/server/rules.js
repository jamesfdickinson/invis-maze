import { createMaze, directions } from "../../../game/src/maze.js";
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
  whistle: "🎵",
};
export const points = (tries) => Math.max(1, 101 - tries);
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
export function share(post, r) {
  return (
    icons[r.player] +
    " I solved Invisible Maze #" +
    post.number +
    " in " +
    r.tries +
    (r.tries === 1 ? " try!" : " tries!")
  );
}
export function rank(rows, shame) {
  rows.sort((a, b) =>
    shame ? b.tries - a.tries : b.points - a.points || a.tries - b.tries,
  );
  let rank = 0;
  return rows.map((r, i) => {
    if (!i || r.points !== rows[i - 1].points || r.tries !== rows[i - 1].tries)
      rank = i + 1;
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
      for (const [i, b] of boards.entries()) {
        const t = totals[i];
        await save(b, {
          points: (t.points || 0) + points(r.tries),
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
export async function standings(db, user, date, period, offset) {
  const b = periods(date)[period];
  if (typeof b !== "string") throw Error("Invalid period");
  const members = await db.zRange(b, 0, -1, { by: "rank" });
  const rows = [];
  for (let i = 0; i < members.length; i += 200) {
    const ids = members.slice(i, i + 200).map((m) => m.member);
    const values = await db.hMGet(b + ":rows", ids);
    values.forEach((v, j) => {
      if (v) rows.push({ ...JSON.parse(v), me: ids[j] === user });
    });
  }
  const ordered = rank(rows, period === "shame");
  return {
    rows: ordered.slice(offset, offset + 25),
    me: ordered.find((r) => r.me),
    total: ordered.length,
  };
}
