import fs from "node:fs";
import { execFileSync } from "node:child_process";
import * as esbuild from "esbuild";
import "./art.mjs";
const watch = process.argv.includes("--watch");
execFileSync(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "build", "--base=./"],
  { cwd: "../game", stdio: "inherit" },
);
const out = "dist/client/";
fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync("../game/dist/index.html", "utf8");
const css = html.match(/href="\.\/(assets\/[^"]+\.css)"/)[1];
fs.copyFileSync("../game/dist/" + css, out + "game.css");
for (const name of ["cat-credit.txt", "dog-credit.txt"])
  fs.copyFileSync("../game/dist/" + name, out + name);
fs.copyFileSync("branding/community.png", out + "icon.png");
const shell =
  '<div id="app" aria-live="polite">Loading maze…</div><div id="notice" role="status"></div><script type="module" src="./client.js"></script>';
const head = '<link rel="stylesheet" href="./client.css">';
fs.writeFileSync(
  out + "play.html",
  html
    .replace(/<script type="module".*<\/script>/, "")
    .replace(
      /<link rel="stylesheet".*>/,
      '<link rel="stylesheet" href="./game.css">' + head,
    )
    .replace("<main>", "<main hidden>")
    .replace("</body>", shell + "</body>"),
);
// Both the post and older local play links open the playable board directly.
fs.copyFileSync(out + "play.html", out + "index.html");
fs.writeFileSync(
  out + "rankings.html",
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invisible Maze</title>' +
    head +
    '</head><body data-expanded="rankings">' +
    shell +
    "</body></html>",
);
for (const options of [
  {
    entryPoints: ["src/client/client.js"],
    outfile: out + "client.js",
    format: "esm",
    platform: "browser",
    loader: { ".png": "dataurl" },
  },
  {
    entryPoints: ["src/server/index.js"],
    outfile: "dist/server/index.js",
    format: "cjs",
    platform: "node",
  },
]) {
  const config = { ...options, bundle: true, minify: !watch, logLevel: "info" };
  if (watch) await (await esbuild.context(config)).watch();
  else await esbuild.build(config);
}
