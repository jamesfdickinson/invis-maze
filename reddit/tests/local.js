import express from "express";
import { api, internal } from "../src/server/api.js";

export function memory() {
  const values = new Map(),
    hashes = new Map();
  function hash(k) {
    if (!hashes.has(k)) hashes.set(k, new Map());
    return hashes.get(k);
  }
  return {
    get: (k) => values.get(k),
    mGet: (keys) => keys.map((k) => values.get(k) ?? null),
    incrBy(k, amount) {
      const next = Number(values.get(k) || 0) + amount;
      values.set(k, String(next));
      return next;
    },
    set(k, v, opt) {
      if (opt?.nx && values.has(k)) return "";
      values.set(k, v);
      return "OK";
    },
    del: (k) => values.delete(k),
    hGet: (k, u) => hash(k).get(u),
    hMGet: (k, ids) => ids.map((u) => hash(k).get(u)),
    hSet: (k, obj) =>
      Object.entries(obj).forEach(([u, v]) => hash(k).set(u, v)),
    hDel: (k, ids) => ids.forEach((u) => hash(k).delete(u)),
    zAdd: (k, m) => hash(k).set(m.member, m.score),
    zRem: (k, ids) => ids.forEach((u) => hash(k).delete(u)),
    zRange: (k) =>
      Array.from(hash(k), ([member, score]) => ({ member, score })),
    watch(k) {
      const at = values.get(k),
        ops = [];
      return new Proxy(
        {
          multi() {},
          unwatch() {},
          exec: () => (values.get(k) === at ? ops.map((f) => f()) : []),
        },
        {
          get: (o, m) =>
            m === "then"
              ? undefined
              : o[m] || ((...args) => ops.push(() => this[m](...args))),
        },
      );
    },
  };
}
export function fakeReddit() {
  const posts = [],
    comments = [];
  return {
    posts,
    comments,
    getNewPosts: () => ({ all: () => posts }),
    submitCustomPost(data) {
      const p = {
        ...data,
        id: "t3_" + posts.length,
        url: "/?post=t3_" + posts.length,
        getPostData: () => data.postData,
        sticky() {
          this.stickied = true;
        },
      };
      posts.push(p);
      return p;
    },
    getPostById: (id) => posts.find((x) => x.id === id),
    getCommentById: (id) => comments.find((x) => x.id === id),
    submitComment(data) {
      const c = {
        ...data,
        parent: data.id,
        id: "t1_" + comments.length,
        distinguish(pin) {
          this.stickied = pin;
        },
      };
      comments.push(c);
      return c;
    },
  };
}
export async function preview(port = 0, host = "127.0.0.1") {
  const db = memory(),
    reddit = fakeReddit(),
    app = express();
  await internal(db, reddit, "local", "install");
  app.use(express.json());
  app.post("/api/:action", async (req, res) => {
    const postId =
      new URL(req.headers.referer || "http://localhost/").searchParams.get(
        "post",
      ) || "t3_0";
    try {
      const result = await api(
        db,
        reddit,
        {
          postId,
          userId: "t2_test",
          username: "MazeMouse",
          subredditName: "InvisibleMazeDev",
        },
        req.params.action,
        req.body,
      );
      res.json(
        req.params.action === "state" ? { ...result, preview: true } : result,
      );
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.use("/standalone", express.static("../game/dist"));
  app.use(express.static("dist/client"));
  const server = app.listen(port, host);
  await new Promise((ok) => server.once("listening", ok));
  return {
    server,
    db,
    reddit,
    url: "http://" + host + ":" + server.address().port,
  };
}
if (process.argv.includes("--serve")) {
  const index = process.argv.indexOf("--host");
  console.log(
    (await preview(4178, index < 0 ? undefined : process.argv[index + 1])).url,
  );
}
