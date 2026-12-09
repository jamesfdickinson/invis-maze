import { chromium } from "playwright";
import assert from "node:assert/strict";
import { preview } from "./local.js";
import { createMaze } from "../../game/src/maze.js";
import { names } from "../../game/src/players.js";
import { runKey } from "../src/server/rules.js";
const { server, url, reddit, db } = await preview(0, process.env.PREVIEW_HOST);
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
  });
  const page = await browser.newPage({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => {
    window.audioStarts = 0;
    window.sampleStarts = [];
    const startSample = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.sampleStarts.push(args[0]);
      return startSample.apply(this, args);
    };
    window.AudioContext = class extends AudioContext {
      constructor(...args) {
        super(...args);
        window.audioStarts++;
      }
    };
    // Observe the generated standalone maze so we can solve it and press Next.
    if (location.pathname.startsWith("/standalone/")) {
      const random = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = (values) => {
        random(values);
        if (values instanceof Uint32Array && values.length === 1)
          window.mazeSeed = values[0];
        return values;
      };
    }
  });
  async function checkPulse(name) {
    assert.deepEqual(
      await page
        .locator("header button")
        .evaluateAll((buttons) => buttons.map((b) => b.id)),
      ["sound", "intro", "switch"],
    );
    const hint = page.locator("#intro.in-view svg");
    await hint.waitFor();
    const headerBefore = await page.locator("header").boundingBox();
    const timing = await hint.evaluate((icon) => {
      const animation = icon.getAnimations()[0];
      animation.pause();
      animation.currentTime = 475;
      const { duration, iterations } = animation.effect.getTiming();
      return { duration, iterations, glow: getComputedStyle(icon).filter };
    });
    assert.equal(timing.duration * timing.iterations, 1900);
    assert.equal(timing.iterations, 2);
    assert.match(timing.glow, /drop-shadow/);
    if (process.env.CAPTURE)
      await page.screenshot({ path: "dist/" + name + ".png" });
    await hint.evaluate(async (icon) => {
      const animation = icon.getAnimations()[0];
      animation.play();
      await animation.finished;
    });
    assert.equal(
      await hint.evaluate((icon) => getComputedStyle(icon).filter),
      "none",
    );
    assert.deepEqual(await page.locator("header").boundingBox(), headerBefore);
    assert.equal(await page.evaluate(() => window.audioStarts), 0);
  }
  async function checkLayouts(capture = false) {
    const layouts = [];
    for (const [width, height] of [
      [320, 512],
      [375, 512],
      [470, 512],
      [540, 512],
      [700, 512],
      [701, 512],
      [716, 512],
      [844, 390],
      [1440, 900],
      [960, 512],
      [375, 667],
      [320, 800],
    ]) {
      await page.setViewportSize({ width, height });
      const layout = await page.evaluate(() => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect();
        const up = rect("#pad button");
        const sound = rect("#sound");
        const play = rect("#intro");
        if (sound.width < 44 || sound.height < 44 ||
            sound.right > play.left || Math.abs(sound.top - play.top) > 1 ||
            Math.abs(play.left + play.width / 2 - innerWidth / 2) > 1 ||
            Boolean(rect("#logo").width) !== (innerWidth > 700))
          throw Error("Expected separate Play and 44px sound buttons");
        if (
          !rect("header #intro").width ||
          [...document.querySelectorAll("#pad svg")].some(
            (icon) =>
              Math.abs(icon.getBoundingClientRect().width - (up.width * 3) / 8) >
              0.1,
          ) ||
          document.querySelectorAll(".controls button").length !== 4 ||
          Math.abs(up.width - Math.max(56, Math.min(72, innerHeight / 10))) >
            0.1
        )
          throw Error("Expected four original-size arrows");
        const screen = rect(".screen");
        const pad = rect("#pad");
        const count = rect("#attempt svg");
        const avatar = rect("#switch");
        const misplaced = count.left < rect("#intro").right ||
          Math.abs(avatar.left - count.right - 8) > 1 ||
          Math.abs(count.top + count.height / 2 - avatar.top - avatar.height / 2) > 1;
        if (misplaced || Math.abs(pad.right - screen.right + 12) > 1 ||
            count.height !== 25 ||
            document.querySelectorAll("#attempt svg").length !== 1)
          throw Error("Unexpected arrow or header number placement");
        const buttons = [...document.querySelectorAll(".controls button, #attempt svg")].map(
          (b) => b.getBoundingClientRect(),
        );
        buttons.forEach((a, i) => {
          for (const b of [rect("#board"), ...buttons.slice(i + 1)])
            if (
              a.left < b.right &&
              b.left < a.right &&
              a.top < b.bottom &&
              b.top < a.bottom
            )
              throw Error("Overlapping controls or maze");
        });
        return [
          rect("header").height,
          rect("#board").width,
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
          ...["#intro", "#attempt", "#switch", "#board", "#pad"].map((s) => rect(s).toJSON()),
        ];
      });
      assert.ok(
        layout[0] === 52 &&
          layout[1] >= 300 &&
          layout[2] === width &&
          layout[3] === height,
        JSON.stringify({ width, layout }),
      );
      layouts.push(layout);
      if (capture && process.env.CAPTURE)
        await page.screenshot({
          path: "dist/feed-" + width + "-" + height + ".png",
        });
    }
    return layouts;
  }
  await page.goto(url + "/standalone/");
  await page.locator("#attempt[title]").waitFor();
  await checkPulse("standalone-pulse");
  const standaloneLayouts = await checkLayouts();
  // At these heights, scaling header icons from the board used to make
  // the board alternate between two sizes on every animation frame.
  for (const height of [820, 980, 1080]) {
    await page.setViewportSize({ width: 1440, height });
    const sizes = await page.evaluate(async () => {
      const board = document.querySelector("#board");
      const widths = [];
      for (let frame = 0; frame < 8; frame++) {
        await new Promise(requestAnimationFrame);
        widths.push(board.clientWidth);
      }
      return widths.slice(3);
    });
    assert.equal(new Set(sizes).size, 1, `Unstable maze at height ${height}: ${sizes}`);
  }
  await page.setViewportSize({ width: 375, height: 667 });
  assert.equal(await page.locator("#pad button").count(), 4);
  await page.locator("header #intro.inviting:enabled").waitFor();
  assert.equal(await page.evaluate(() => window.audioStarts), 0);
  assert.equal(await page.locator("#vibration").count(), 0);
  assert.equal(await page.locator("#cargo").textContent(), "");
  await page.keyboard.press("ArrowLeft");
  await page.locator('#attempt[title="Try 2"]').waitFor();
  assert.equal(await page.locator("#intro.inviting").count(), 0);
  const first = createMaze(8, 8, await page.evaluate(() => window.mazeSeed));
  for (let i = 1; i < first.solution.length; i++) {
    const delta = first.solution[i] - first.solution[i - 1];
    await page.keyboard.press(
      ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"][
        [-8, 1, 8, -1].indexOf(delta)
      ],
    );
  }
  await page.locator('#attempt[title="Try 2"]').waitFor();
  await page.tap("#again");
  await page.locator('#attempt[title="Try 1"]').waitFor();
  await page.locator("#intro:disabled").waitFor();
  assert.match(
    await page.locator("#intro").getAttribute("title"),
    /Hint ready in/,
  );
  // A saved Whistle stays selected as Bird. Exercise each new voice and
  // verify that the full roster fits a narrow phone.
  await page.evaluate((owned) => {
    localStorage.setItem(
      "maze.players",
      JSON.stringify({ owned, active: "whistle", remaining: 2, cleared: true }),
    );
  }, Object.keys(names));
  await page.setViewportSize({ width: 320, height: 512 });
  await page.reload();
  await page.getByRole("button", { name: "Avatar · Bird" }).click();
  await page.getByRole("dialog", { name: "Avatar" }).waitFor();
  assert.equal(await page.locator("#choices canvas").count(), 12);
  assert.ok(
    await page
      .locator("#choices")
      .evaluate((grid) => grid.scrollWidth <= grid.clientWidth),
  );
  if (process.env.CAPTURE) await page.screenshot({ path: "dist/players.png" });
  for (const name of ["Bird", "Bat", "Goat", "Crab"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name: "Avatar · " + name }).click();
  }
  await page.reload();
  await page.getByRole("button", { name: "Avatar · Crab" }).waitFor();
  await page.setViewportSize({ width: 375, height: 667 });
  db.set(
    "profile:t2_test",
    JSON.stringify({
      owned: ["classic", "cat"],
      active: "cat",
      remaining: 2,
      cleared: true,
      pending: false,
    }),
  );
  await page.goto(url);
  assert.equal(await page.locator("#play").count(), 0);
  await page.locator("#attempt[title]").waitFor();
  assert.equal(await page.evaluate(() => window.audioStarts), 0);
  const samples = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((entry) => new URL(entry.name).pathname)
        .filter((path) => path.includes("-samples")),
    );
  assert.deepEqual(await samples(), []);
  await page.route(
    "**/cat-samples.js",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 350));
      await route.continue();
    },
    { times: 1 },
  );
  await page.locator("header #intro.inviting:enabled").waitFor();
  await page.tap("#intro");
  await page.locator("#intro:disabled").waitFor();
  assert.equal(await page.locator("#intro.inviting").count(), 0);
  assert.equal(await page.evaluate(() => window.audioStarts), 1);
  await page.waitForFunction(() => window.sampleStarts.length > 1);
  assert.deepEqual(await samples(), ["/cat-samples.js"]);
  const notes = await page.evaluate(() => window.sampleStarts);
  assert.ok(notes.slice(1).every((time, i) => time > notes[i]));
  await page.reload();
  await page.locator("#attempt[title]").waitFor();
  assert.equal(await page.evaluate(() => window.audioStarts), 0);
  await checkPulse("play-pulse");
  assert.equal(await page.locator("#tools").isVisible(), false);
  assert.equal(await page.locator("#vibration").count(), 0);
  assert.equal(await page.locator("#ranks,#join,#full").count(), 0);
  assert.deepEqual(await checkLayouts(true), standaloneLayouts);
  await page.setViewportSize({ width: 375, height: 667 });
  if (process.env.CAPTURE) await page.screenshot({ path: "dist/phone.png" });
  const state = () =>
    page.evaluate(() =>
      fetch("/api/state", { method: "POST" }).then((r) => r.json()),
    );
  const { post } = await state();
  const { solution } = createMaze(8, 8, post.seed);
  const path = solution
    .map((v, i, a) => [-8, 1, 8, -1].indexOf(v - a[i - 1]))
    .slice(1);
  const move = (d) =>
    page.keyboard.press(["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"][d]);
  // Chrome drops the synthetic click when a finger drifts during a tap.
  const mobile = await page.context().newCDPSession(page);
  async function driftingTap(locator, position, distance = 20) {
    const box = await locator.boundingBox();
    const x = box.x + (position?.x ?? box.width / 2);
    const y = box.y + (position?.y ?? box.height / 2);
    for (const type of ["touchStart", "touchMove", "touchEnd"])
      await mobile.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd"
            ? []
            : [{ x: type === "touchMove" ? x + distance : x, y }],
      });
  }
  // Simulate a committed collision whose acknowledgement never reaches the browser.
  await page.route(
    "**/api/moves",
    async (route) => {
      const response = await route.fetch();
      assert.ok(response.ok());
      await route.abort();
    },
    { times: 1 },
  );
  await driftingTap(page.locator('[data-dir="3"]'), undefined, 45);
  await driftingTap(page.locator('[data-dir="3"]'));
  await page.getByText(/Saving delayed/).waitFor();
  await page.reload();
  await page.locator('#attempt[title="Try 2"]').waitFor();
  await page.goto(url + "/?post=t3_1");
  await page.click("#full");
  await page.locator("#unfinished .mine").waitFor();
  await page.locator("#unfinished .mine").scrollIntoViewIfNeeded();
  if (process.env.CAPTURE)
    await page.screenshot({ path: "dist/unfinished.png" });
  assert.equal(await page.locator("#back,#refresh,#winners,#shame").count(), 0);
  await page.goBack();
  await page.locator("#rankWindow").waitFor({ state: "hidden" });
  await page.goto(url);
  await page.locator('#attempt[title="Try 2"]').waitFor();
  await move(path[0]);
  await page.waitForFunction(
    async () =>
      (await (await fetch("/api/state", { method: "POST" })).json()).run.rev ===
      2,
  );
  await page.reload();
  await page.locator("#attempt[title]").waitFor();
  const key = "day:" + post.date;
  for (let i = 0; i < 29; i++) {
    const id = "test" + i,
      points = Math.max(1, 7 - i);
    db.zAdd(key, { member: id, score: points });
    db.hSet(key + ":rows", {
      [id]: JSON.stringify({
        name: "Runner" + i,
        icon: "🐸",
        points,
        tries: 3 + i,
        games: 1,
      }),
    });
  }
  // The opening always includes a right turn. Aim several cells right and
  // one row off, alternating mouse and touch to exercise both input paths.
  const board = page.locator("#board");
  const size = (await board.boundingBox()).width / 8;
  for (let i = 1; i < 6; i++) {
    const col = solution[i] % 8,
      row = Math.floor(solution[i] / 8);
    const right = path[i] === 1;
    const position = {
      x: (col + 0.5 + (right ? 3 : 0.25)) * size,
      y:
        (row + 0.5 + (right ? (row < 4 ? 1 : -1) : path[i] === 0 ? -1 : 1)) *
        size,
    };
    if (i === 1) await driftingTap(board, position);
    else if (i % 2) await board.click({ position });
    else await board.tap({ position });
  }
  for (const d of path.slice(6)) await move(d);
  await page.locator("#mini .miniRow").first().waitFor();
  await page.setViewportSize({ width: 375, height: 512 });
  for (const width of [320, 375, 716, 960]) {
    await page.setViewportSize({ width, height: 512 });
    await page.waitForFunction(
      (expected) =>
        document.querySelectorAll("#mini .miniRow:not([hidden])").length ===
        expected,
      width >= 716 ? 10 : 4,
    );
    if (process.env.CAPTURE)
      await page.screenshot({ path: "dist/solved-" + width + ".png" });
    assert.ok(
      await page.evaluate(() => {
        const box = (id) => document.getElementById(id).getBoundingClientRect();
        const b = box("board"),
          m = box("mini"),
          full = box("full"),
          share = box("share"),
          a = box("winActions"),
          links = box("invite");
        return (
          (b.bottom <= m.top || b.right <= m.left) &&
          m.bottom <= full.top &&
          share.bottom <= links.top &&
          (b.bottom <= share.top
            ? full.right <= share.left &&
              full.top === share.top &&
              full.bottom === share.bottom
            : b.right <= share.left && links.bottom <= m.top) &&
          Math.max(m.bottom, a.bottom, links.bottom) <= innerHeight &&
          document.documentElement.scrollWidth === innerWidth &&
          m.right <= innerWidth &&
          a.left >= 0
        );
      }),
    );
  }
  await page.setViewportSize({ width: 716, height: 300 });
  await page.waitForFunction(() => {
    const win = document.querySelector("#win");
    const count = win.querySelectorAll(".miniRow:not([hidden])").length;
    return count > 4 && count < 10 && win.scrollHeight <= win.clientHeight;
  });
  await page.setViewportSize({ width: 375, height: 512 });
  const checkFinish = async () => {
    await page.locator("#mini .miniRow").first().waitFor();
    assert.equal(await page.isVisible("#again"), false);
    for (const id of ["board", "finishBanner", "full", "invite"])
      assert.ok(await page.isVisible("#" + id));
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
  };
  await checkFinish();
  assert.equal(await page.locator("#replay,#place,#mini small").count(), 0);
  assert.deepEqual(await page.locator("#mini b:visible").allTextContents(), [
    "2",
    "2",
    "3",
    "3",
  ]);
  assert.equal(await page.locator("#invite a").count(), 1);
  assert.equal(
    await page.locator("#invite").textContent(),
    "Join r/InvisibleMaze",
  );
  assert.equal(
    await page
      .getByRole("link", { name: "r/InvisibleMaze", exact: true })
      .getAttribute("href"),
    "https://www.reddit.com/r/InvisibleMaze/",
  );
  assert.equal(await page.locator("#mini .miniRow:visible").count(), 4);
  assert.equal(reddit.comments.length, 1);
  assert.equal(
    (await page.locator("#finishBanner strong").innerText()).trim(),
    "2 tries",
  );
  await page.locator('#finishBanner .portrait[aria-label="Cat"]').waitFor();
  assert.equal(await page.locator("#mini .tag").count(), 0);
  await page.click("#share");
  await page.getByText("Shared", { exact: true }).first().waitFor();
  assert.equal(reddit.comments.length, 2);
  assert.match(reddit.comments[1].text, /^🐈 /);
  assert.match(reddit.comments[1].text, /2 tries!$/);
  await page.tap("#full");
  await page.locator("#day[aria-pressed=true]").waitFor();
  const scroll = page.locator("#rankWindow");
  assert.equal(await scroll.locator("h1").textContent(), "Playtest rankings");
  assert.doesNotMatch(await scroll.textContent(), /Includes test scores/i);
  assert.deepEqual(await page.locator("#rankedList th").allTextContents(), [
    "Rank",
    "Player",
    "Tries",
    "Points",
  ]);
  const behind = await page.evaluate(() => window.scrollY);
  if (process.env.CAPTURE) await page.screenshot({ path: "dist/ranks.png" });
  const box = await scroll.boundingBox();
  const touch = await page.context().newCDPSession(page);
  const swipe = (type, y) =>
    touch.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y === undefined ? [] : [{ x: box.x + 90, y }],
    });
  await swipe("touchStart", box.y + box.height - 25);
  for (let y = box.y + box.height - 45; y > box.y + 30; y -= 24)
    await swipe("touchMove", y);
  await swipe("touchEnd");
  await page.waitForFunction(
    () => document.querySelector("#rankWindow").scrollTop > 0,
  );
  assert.equal(await page.evaluate(() => window.scrollY), behind);
  await page.tap("#rankedList .more");
  await page.locator("#rankedList .more").waitFor({ state: "detached" });
  assert.equal(await scroll.locator("#rankedList tbody tr").count(), 40);
  await page.locator("#wallTitle").scrollIntoViewIfNeeded();
  assert.equal(await page.locator("#wallTitle").textContent(), "Wall of Shame");
  assert.equal(await page.locator("#unfinished .mine").count(), 0);
  for (const period of ["week", "month"]) {
    await page.click("#" + period);
    await page.locator("#" + period + "[aria-pressed=true]").waitFor();
    assert.deepEqual(await page.locator("#rankWindow th").allTextContents(), [
      "Rank",
      "Player",
      "Wins",
      "Points",
    ]);
    assert.equal(await page.locator("#rankWindow .mine td").count(), 4);
  }
  assert.equal(await page.locator("#unfinished").count(), 0);
  await page.keyboard.press("Escape");
  await page.locator("#rankWindow").waitFor({ state: "hidden" });
  await page.goto(url);
  await checkFinish();
  const solved = () => page.locator("#board").evaluate((c) => c.toDataURL());
  const original = await solved();
  // Restore a pending unlock on the completed run, then start another maze.
  const profile = (await state()).profile;
  db.set("profile:t2_test", JSON.stringify({ ...profile, pending: true }));
  await page.reload();
  await page.locator("#reveal.shown").waitFor();
  assert.equal(await page.evaluate(() => window.audioStarts), 0);
  await page.click("#ok");
  await checkFinish();
  assert.equal(await solved(), original);
  assert.notEqual((await state()).profile.active, "classic");
  await page.reload();
  await checkFinish();
  assert.equal(await solved(), original);
  await page.locator('#finishBanner .portrait[aria-label="Cat"]').waitFor();
  const savedRun = (await state()).run;
  for (let i = 0; i < 9; i++) await page.tap("#board");
  assert.ok(await page.isVisible("#finishBanner"));
  await driftingTap(page.locator("#board"));
  await page.locator('#attempt[title="Try 1"]').waitFor();
  assert.deepEqual((await state()).run, savedRun);
  assert.notEqual(
    await page.locator("#switch").getAttribute("title"),
    "Avatar · Ghost",
  );
  assert.equal(await page.locator("#join,#full").count(), 0);
  for (const d of path) await move(d);
  await page.locator("#mini .miniRow").first().waitFor();
  assert.equal(
    (await page.locator("#finishBanner strong").innerText()).trim(),
    "1 try",
  );
  assert.equal(
    await page.locator("#finishBanner strong").getAttribute("title"),
    "Maze #" + post.number,
  );
  assert.equal((await state()).run.tries, 2);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      value: async ({ text }) => {
        window.replayShare = text;
      },
    }),
  );
  await page.click("#share");
  assert.match(await page.evaluate(() => window.replayShare), /in 1 try!/);
  assert.equal(reddit.comments.length, 2);
  const bonus = {
    ...post,
    id: "t3_bonus",
    kind: "practice",
    number: 1,
    title: "Invisible Maze • Bonus practice",
  };
  db.set("post:" + bonus.id, "practice:legacy");
  db.set("practice:legacy", JSON.stringify(bonus));
  db.set(
    runKey(bonus.id, "t2_test"),
    JSON.stringify({ ...savedRun, ranked: false, tries: 32 }),
  );
  await page.goto(url + "/?post=" + bonus.id);
  const result = page.locator("#finishBanner strong");
  assert.equal((await result.innerText()).trim(), "32 tries");
  assert.equal(await result.getAttribute("title"), "Maze #" + bonus.seed);
  await page.locator('#finishBanner .portrait[aria-label="Cat"]').waitFor();
  await page.getByText("Maze clear!", { exact: true }).waitFor();
  assert.doesNotMatch(
    await page.locator("#finishBanner").innerText(),
    /Practice/,
  );
  await page.locator("#mini .miniRow").first().waitFor();
  if (process.env.CAPTURE)
    await page.screenshot({ path: "dist/numbered-finish.png" });
  await page.click("#share");
  await page.locator("#share.shared").waitFor();
  assert.equal(reddit.comments.at(-1).parent, bonus.id);
  assert.equal(
    reddit.comments.at(-1).text,
    "🐈 I solved Invisible Maze #" + bonus.seed + " in 32 tries!",
  );
  await page.reload();
  await page.locator("#share.shared:disabled").waitFor();
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(url + "/?post=t3_1");
  await page.locator("#today").waitFor();
  assert.deepEqual(await page.locator("#app th").allTextContents(), [
    "Rank",
    "Player",
    "Tries",
    "Points",
  ]);
  await page.getByRole("heading", { name: "Today’s top players" }).waitFor();
  for (const [width, height] of [
    [628, 512],
    [320, 360],
    [375, 512],
    [960, 600],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await page.waitForFunction(
      () => document.documentElement.scrollHeight <= innerHeight,
    );
    const count = await page.locator("#app tbody tr:visible").count();
    assert.ok(count >= (height >= 512 ? 10 : 4), String(count));
    if (process.env.CAPTURE)
      await page.screenshot({ path: "dist/preview-" + width + ".png" });
  }
  await page.click("#full");
  await page.locator("#rankWindow .mine").waitFor();
  assert.doesNotMatch(
    await page.locator("#app").textContent(),
    /Includes test scores|Next maze in/i,
  );
  await page.keyboard.press("Escape");
  await page.click("#today");
  await page.locator("#board").waitFor();
  await page.goto(url + "/rankings.html");
  await page.locator("#rankWindow[open] #week").waitFor();
  assert.equal(await page.locator("main").count(), 0);
  // Open dates out of order with no completed games. Seed 12 places the
  // chest on the solution, so we can also verify the actual avatar award.
  db.set("profile:t2_test", JSON.stringify({
    owned: ["classic"], active: "classic", remaining: 2, cleared: false, pending: false,
  }));
  for (const number of [6, 4, 2, 5, 1, 3]) {
    const id = "t3_chest" + number;
    db.set("post:" + id, id);
    db.set(id, JSON.stringify({ ...post, id, number, seed: 12, date: "2020-01-0" + number }));
    await page.goto(url + "/?post=" + id);
    await page.locator('#attempt[title="Try 1"]').waitFor();
    assert.equal((await page.textContent("#cargo")).includes("chest"), [3, 6].includes(number));
  }
  await page.reload();
  await page.locator('#attempt[title="Try 1"]').waitFor();
  const route = createMaze(8, 8, 12).solution;
  for (let i = 1; i < route.length; i++)
    await move([-8, 1, 8, -1].indexOf(route[i] - route[i - 1]));
  await page.locator("#reveal.shown").waitFor();
  await page.click("#ok");
  await page.locator("#finishBanner").waitFor();
  assert.equal((await state()).profile.owned.length, 2);
  assert.deepEqual(errors, []);
  console.log(
    "Standalone, mobile collision/reload, resume, finish, share, daily-only shame and desktop leaderboard passed.",
  );
} finally {
  await browser?.close();
  server.close();
}
