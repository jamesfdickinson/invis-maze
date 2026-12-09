import { PNG } from "pngjs";
import fs from "node:fs";
import { names } from "../../game/src/players.js";
const sheet = PNG.sync.read(fs.readFileSync("../game/src/assets/sprites.png"));
const count = Object.keys(names).length;
// Use the light pixels as a mask so portraits inherit each leaderboard row's ink.
const masks = new PNG({ width: 16, height: 16 * count });
for (let y = 0; y < masks.height; y++)
  for (let x = 0; x < 16; x++) {
    const color = sheet.data.readUInt32BE(4 * (y * sheet.width + x));
    if (color & 255 && color !== 0x101916ff)
      masks.data.writeUInt32BE(0xffffffff, 4 * (y * 16 + x));
  }
fs.mkdirSync("dist/client", { recursive: true });
fs.writeFileSync("dist/client/players.png", PNG.sync.write(masks));

// The standalone build owns the artwork. Only platform sizes and the
// circular crop preview belong here.
export function inheritIcon(source) {
  const bytes = fs.readFileSync(source);
  const icon = PNG.sync.read(bytes);
  if (icon.width !== icon.height) throw Error("The game icon must be square.");
  fs.mkdirSync("branding", { recursive: true });
  function resized(size, circle = false) {
    const out = new PNG({ width: size, height: size });
    const scale = icon.width / size;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (
          circle &&
          Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) > size / 2
        )
          continue;
        const i =
          Math.floor((y + 0.5) * scale) * icon.width +
          Math.floor((x + 0.5) * scale);
        out.data.writeUInt32BE(
          icon.data.readUInt32BE(i * 4),
          4 * (y * size + x),
        );
      }
    return PNG.sync.write(out);
  }
  // Devvit caps the 1024px upload at 500 KB. Reduce RGB precision only
  // as needed on the packaged copy, preserving transparency and dimensions.
  let app = icon.width === 1024 ? bytes : resized(1024);
  if (app.length > 500000) {
    const png = PNG.sync.read(app);
    const original = Buffer.from(png.data);
    for (let bits = 8; bits >= 4 && app.length > 500000; bits--) {
      const levels = (1 << bits) - 1;
      for (let i = 0; i < original.length; i++)
        if (i % 4 !== 3)
          png.data[i] = Math.round(Math.round(original[i] * levels / 255) * 255 / levels);
      app = PNG.sync.write(png, { deflateStrategy: 0 });
    }
    if (app.length > 500000) throw Error("Reddit app icon exceeds 500 KB");
  }
  fs.writeFileSync("branding/app.png", app);
  fs.writeFileSync("branding/community.png", resized(256));
  fs.writeFileSync("branding/circle-preview.png", resized(256, true));
}
