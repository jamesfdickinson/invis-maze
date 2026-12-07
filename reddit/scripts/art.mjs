// Compose the game's original tiles on an integer pixel grid.
import { PNG } from "pngjs";
import fs from "node:fs";
const sheet = PNG.sync.read(fs.readFileSync("../game/src/assets/sprites.png"));
const art = new PNG({ width: 64, height: 64 });
function rect(x, y, w, h, rgb) {
  for (let j = y; j < y + h; j++)
    for (let i = x; i < x + w; i++)
      art.data.writeUInt32BE(rgb, 4 * (64 * j + i));
}
rect(0, 0, 64, 64, 0x102131ff);
for (const [x, y, w, h] of [
  [0, 14, 22, 3],
  [19, 7, 3, 9],
  [29, 0, 3, 16],
  [29, 13, 10, 3],
  [5, 24, 7, 3],
  [9, 24, 3, 17],
  [0, 38, 10, 3],
  [16, 51, 14, 3],
  [27, 53, 3, 11],
  [39, 45, 3, 12],
  [40, 45, 16, 3],
  [53, 35, 11, 3],
  [47, 54, 17, 3],
])
  rect(x, y, w, h, 0x438788ff);
for (const [x, y] of [
  [35, 37],
  [40, 37],
  [45, 37],
  [45, 32],
])
  rect(x, y, 2, 2, 0xffd164ff);
function tile(col, row, x, y, s) {
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 16; i++) {
      let c = sheet.data.readUInt32BE(
        4 * ((16 * row + j) * sheet.width + 16 * col + i),
      );
      if (c & 255)
        rect(x + i * s, y + j * s, s, s, c === 0xff00ffff ? 0xffc451ff : c);
    }
}
tile(0, 0, 10, 16, 2);
tile(1, 6, 38, 14, 1);
fs.mkdirSync("branding", { recursive: true });
for (const [name, size] of [
  ["original", 2048],
  ["app", 1024],
  ["community", 256],
]) {
  const out = new PNG({ width: size, height: size });
  for (let i = 0; i < size * size; i++)
    out.data.writeUInt32BE(
      art.data.readUInt32BE(
        4 *
          (Math.floor(((i / size) * 64) / size) * 64 +
            Math.floor(((i % size) * 64) / size)),
      ),
      4 * i,
    );
  fs.writeFileSync("branding/" + name + ".png", PNG.sync.write(out));
}
