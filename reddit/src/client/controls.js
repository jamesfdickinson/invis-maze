import { pixelText, letters } from "../../../game/src/pixels.js";

// Keep the original label available to screen readers and text selection.
export function letterControls(root) {
  for (const el of root.querySelectorAll("button,h1,h2,.tag,.dayLabel,th")) {
    if (el.querySelector("svg")) continue;
    const label = el.textContent.trim();
    const artLabel = label.replaceAll("’", "'");
    if (
      !label ||
      [...artLabel.toUpperCase()].some((c) => c !== " " && !letters[c])
    )
      continue;
    const text = document.createElement("span");
    text.className = "pixelLabel";
    text.textContent = label;
    el.replaceChildren(text, pixelText(artLabel));
  }
}
