import { chromium } from "playwright";
import assert from "node:assert/strict";
import { preview } from "./local.js";
import { createMaze } from "../../game/src/maze.js";
const { server, url, reddit } = await preview(0, process.env.PREVIEW_HOST);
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
  await page.goto(url + "/standalone/");
  await page.locator("#attempt[title]").waitFor();
  await page.keyboard.press("ArrowLeft");
  await page.locator('#attempt[title="Try 2"]').waitFor();
  await page.goto(url);
  await page.tap("#play");
  await page.locator("#attempt[title]").waitFor();
  assert.equal(await page.locator("#tools").isVisible(), false);
  const state = () =>
    page.evaluate(() =>
      fetch("/api/state", { method: "POST" }).then((r) => r.json()),
    );
  const { post } = await state();
  const path = createMaze(8, 8, post.seed)
    .solution.map((v, i, a) => [-8, 1, 8, -1].indexOf(v - a[i - 1]))
    .slice(1);
  const move = (d) =>
    page.keyboard.press(["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"][d]);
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
  await page.tap('[data-dir="3"]');
  await page.getByText(/Saving delayed/).waitFor();
  await page.reload();
  await page.locator('#attempt[title="Try 2"]').waitFor();
  await page.click("#ranks");
  await page.click("#shame");
  await page.locator(".mine").waitFor();
  await page.click("#back");
  await move(path[0]);
  await page.waitForFunction(
    async () =>
      (await (await fetch("/api/state", { method: "POST" })).json()).run.rev ===
      2,
  );
  await page.reload();
  await page.locator("#attempt[title]").waitFor();
  for (const d of path.slice(1)) await move(d);
  await page.click("#share");
  assert.equal(await page.locator("#day").getAttribute("aria-pressed"), "true");
  await page.click("#cancel");
  assert.equal(reddit.comments.length, 1);
  await page.click("#share");
  await page.click("#send");
  await page.getByText("Result shared", { exact: false }).first().waitFor();
  assert.equal(reddit.comments.length, 2);
  assert.match(reddit.comments[1].text, /2 tries!$/);
  await page.click("#shame");
  await page.locator("#shame[aria-pressed=true]").waitFor();
  assert.equal(await page.locator(".mine").count(), 0);
  await page.click("#winners");
  await page.click("#week");
  await page.locator(".mine").waitFor();
  await page.click("#month");
  await page.locator(".mine").waitFor();
  await page.goto(url);
  await page.click("#back");
  await page.locator('#attempt[title="Try 1"]').waitFor();
  await page.click("#ranks");
  await page.getByRole("button", { name: "Resume maze" }).click();
  for (const d of path) await move(d);
  await page.getByText("1 try · Practice").waitFor();
  assert.equal((await state()).run.tries, 2);
  assert.equal(await page.locator("#share").count(), 0);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(url + "/?post=t3_1");
  await page.locator(".mine").waitFor();
  assert.equal(await page.locator("#today").isVisible(), true);
  assert.deepEqual(errors, []);
  console.log(
    "Standalone, mobile collision/reload, resume, finish, share, daily-only shame and desktop leaderboard passed.",
  );
} finally {
  await browser?.close();
  server.close();
}
