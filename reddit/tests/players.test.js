import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PNG } from "pngjs";
import { names } from "../../game/src/players.js";
import { icons } from "../src/server/rules.js";

test("Reddit and the game share the roster and sprite layout", () => {
  assert.deepEqual(Object.keys(icons), Object.keys(names));
  assert.equal(new Set(Object.values(icons)).size, 12);
  const sheet = PNG.sync.read(
    readFileSync(new URL("../../game/src/assets/sprites.png", import.meta.url)),
  );
  assert.equal(sheet.width, 8 * 16);
  assert.equal(sheet.height, (Object.keys(names).length + 1) * 16);
  function colors(row, first, end) {
    const result = new Set();
    for (let y = row * 16; y < (row + 1) * 16; y++)
      for (let x = first * 16; x < end * 16; x++) {
        const pixel = sheet.data.readUInt32BE(4 * (y * sheet.width + x));
        if (pixel & 255) result.add(pixel);
      }
    return result;
  }
  for (const [row, name] of Object.values(names).entries()) {
    assert.equal(colors(row, 0, 1).size, 2, name);
    for (let col = 1; col <= 3; col++)
      assert.deepEqual(
        colors(row, col, col + 1),
        new Set([0x101916ff, 0xff565cff]),
        name,
      );
    const trail = colors(row, 4, 8);
    assert.ok(trail.size > 0 && trail.size <= 2, name);
  }
  for (let col = 0; col < 5; col++)
    assert.ok(colors(Object.keys(names).length, col, col + 1).size);
});
