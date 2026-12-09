import { copyFileSync } from "node:fs";

const source = new URL("../../images/invisible-maze-devpost.png", import.meta.url);
for (const target of ["../public/icon.png", "../../images/icon.png"]) {
  copyFileSync(source, new URL(target, import.meta.url));
}
