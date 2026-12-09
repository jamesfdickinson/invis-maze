import "./client.css";
import { letterControls } from "./controls.js";
import {
  canRunAsUser,
  navigateTo,
  requestExpandedMode,
  exitExpandedMode,
} from "@devvit/web/client";
import { share, icons, mazeNumber, points, par } from "../server/rules.js";
import { createTelemetryClient } from "@devvit/analytics/client/reddit";
import { mazeJourney } from "./journey.js";
import { themes, themeIndexFor } from "../../../game/src/themes.js";
import { names } from "../../../game/src/players.js";
const $ = (id) => document.getElementById(id),
  app = $("app"),
  notice = $("notice"),
  main = document.querySelector("main");
let local =
  location.hostname === "localhost" || location.hostname === "127.0.0.1";
const expanded = document.body.dataset.expanded === "rankings";
const panel = document.createElement("dialog");
panel.id = "rankWindow";
panel.setAttribute("aria-label", "Full leaderboard");
document.body.append(panel);

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
let state,
  period = "day",
  playing = false,
  practice = false,
  sequence = 0,
  queue = [],
  busy = false,
  storageKey,
  profileWrites = Promise.resolve();
async function api(action, data = {}) {
  const res = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    keepalive: true,
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error || "Connection failed");
  return json;
}
function warn(e) {
  notice.textContent = e.message;
}
function bind(id, fn) {
  if ($(id)) $(id).onclick = (e) => Promise.resolve(fn(e)).catch(warn);
}
function communityLinks(compact = false) {
  return (
    '<div id="invite">Join <a href="https://www.reddit.com/r/InvisibleMaze/" target="_blank" rel="noopener">r/InvisibleMaze</a>' +
    (compact ? "" : " for tomorrow’s maze") +
    "</div>"
  );
}
function saveQueue() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(queue));
  } catch {}
}
async function flush() {
  if (busy || !queue.length) return;
  busy = true;
  try {
    while (queue.length) {
      const batch = queue[0];
      batch.sent = true;
      saveQueue();
      state.run = await api("moves", batch);
      queue.shift();
      saveQueue();
      notice.textContent = "";
    }
    if (state.run.won && playing) {
      await profileWrites;
      await finish();
    }
  } catch (e) {
    if (e.message.includes("Run changed")) {
      queue = [];
      saveQueue();
      if (main) main.hidden = true;
      playing = false;
      app.hidden = false;
      app.textContent = e.message;
      return;
    }
    notice.textContent =
      "Saving delayed. Keep this open to retry. " + e.message;
    setTimeout(flush, 1800);
  } finally {
    busy = false;
  }
}
function track({ dir, player }) {
  if (practice) return;
  let last = queue.at(-1);
  if (!last || last.sent || last.moves.length >= 128) {
    last = {
      // LAN previews use HTTP, where randomUUID is unavailable on phones.
      id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
      rev: last ? last.rev + last.moves.length : state.run.rev,
      moves: [],
    };
    queue.push(last);
  }
  last.player = player;
  last.moves.push(dir);
  saveQueue();
  flush();
}
function wireCommunity() {
  if (!local)
    for (const link of document.querySelectorAll("#invite a")) {
      link.onclick = (event) => {
        event.preventDefault();
        navigateTo(link.href);
      };
    }
}
function fitLeaders() {
  const rows = [...$("mini").children];
  const stacked = getComputedStyle($("finishBanner")).gridRowStart === "1";
  rows.forEach((row, i) => {
    row.hidden = !stacked && i >= 4;
  });
  if (!stacked) return;
  // Reserve space for the result, buttons and a little breathing room.
  let excess = $("winActions").offsetHeight + 20 - $("win").clientHeight;
  const heights = rows.map((row) => row.offsetHeight);
  for (let i = rows.length - 1; i > 0 && excess > 0; i--) {
    rows[i].hidden = true;
    excess -= heights[i];
  }
}
async function finish(r = state.run) {
  const mini = $("mini");
  const ranked = !practice && r.ranked;
  const { tries } = r;
  const icon = portrait(icons[r.player]);
  const banner = document.createElement("div");
  banner.id = "finishBanner";
  const summary = document.createElement("div");
  summary.className = "finishResult";
  banner.append(summary);
  const result = document.createElement("strong");
  result.title = "Maze #" + mazeNumber(state.post);
  if (!ranked)
    summary.insertAdjacentHTML(
      "beforeend",
      "<span>" + icon + " Maze clear!</span>",
    );
  result.innerHTML =
    (ranked ? icon + " " : "") + tries + (tries === 1 ? " try" : " tries");
  summary.append(result);
  if (practice) {
    banner.insertAdjacentHTML(
      "beforeend",
      '<button id="share" title="Share or copy this result">Share</button>',
    );
  } else {
    banner.insertAdjacentHTML(
      "beforeend",
      state.shared
        ? '<button id="share" disabled class="shared">Shared</button>'
        : '<button id="share" title="Post your result as a Reddit comment">Share</button>',
    );
  }
  mini.insertAdjacentHTML(
    "afterend",
    '<div id="winActions"><div id="leaders"><button id="full">Leaderboard</button></div>' +
      communityLinks(true) +
      "</div>",
  );
  $("leaders").prepend(mini);
  $("invite").before(banner);
  // Only count taps after the result is saved. Replay never replaces a ranked run.
  let taps = 0;
  $("board").addEventListener("solvedtap", async () => {
    if (++taps !== 10) return;
    await profileWrites;
    const url = new URL(location.href);
    url.searchParams.set("practice", "1");
    location.replace(url.href);
  });
  bind("full", openRankings);
  wireShare(r);
  wireCommunity();
  letterControls($("winActions"));
  try {
    const { rows, archivedDate } = await api("scores", {
      period: "day",
      offset: 0,
    });
    mini.setAttribute(
      "aria-label",
      (archivedDate || "Today") + " leaders by fewest tries",
    );
    mini.innerHTML = rows.length
      ? rows
          .slice(0, 10)
          .map(
            (x) =>
              '<div class="miniRow' +
              (x.me ? " mine" : "") +
              '"><span>' +
              x.rank +
              "</span><span>" +
              portrait(x.icon) +
              " " +
              playerName(x) +
              "</span><b>" +
              x.tries +
              "</b></div>",
          )
          .join("")
      : "No ranked finishes yet.";
    const observer = new ResizeObserver(fitLeaders);
    observer.observe($("win"));
    observer.observe(banner);
    fitLeaders();
  } catch {
    mini.textContent = "Open leaderboard for rankings.";
  }
}
function openRankings(event) {
  if (!local)
    return requestExpandedMode(event, "rankings", {
      title: "Invisible Maze leaderboards",
    });
  history.pushState({ rankings: true }, "", "#rankings");
  return showRankings();
}
function showRankings() {
  period = "day";
  panel.showModal();
  return scores();
}
function closeRankings() {
  if (expanded && !local) return exitExpandedMode();
  if (expanded) return location.assign("/" + location.search);
  if (history.state?.rankings) history.back();
  else panel.close();
}
window.addEventListener("popstate", () => {
  if (!local || expanded) return;
  if (history.state?.rankings) showRankings();
  else panel.close();
});
panel.addEventListener("cancel", (e) => {
  e.preventDefault();
  closeRankings();
});
async function play(replay) {
  sequence++;
  playing = true;
  main.hidden = false;
  app.hidden = true;
  practice = !state.user || (state.run.won && replay);
  const mini = document.createElement("div");
  mini.id = "mini";
  mini.setAttribute("role", "region");
  mini.setAttribute("aria-label", "Today’s leaders by fewest tries");
  mini.setAttribute("aria-live", "polite");
  mini.textContent = "Saving…";
  $("win").append(mini);
  $("again").disabled = true;
  const { start } = await import("../../../game/src/game.js");
  const journey = local ? null : mazeJourney(createTelemetryClient({
    storageKey: "maze-journey:" + state.post.id,
  }));
  await start({
    seed: state.post.seed,
    chestLevel: mazeNumber(state.post) % 3 === 0,
    singleMaze: true,
    robotBeep: true,
    debugControls: false,
    paused: () => !playing || panel.open,
    initialState: practice ? undefined : state.run,
    storage: {
      load: () => state.profile || {},
      save: (value) => {
        if (!state.user) return;
        profileWrites = profileWrites
          .then(() => api("profile", value))
          .catch(warn);
      },
    },
    onProgress: (move) => {
      journey?.move(move);
      track(move);
    },
    onWin: (r) => {
      journey?.win(points(r.tries, par(state.post.seed)));
      if (practice) finish(r);
    },
  });
  journey?.ready();
  if (state.run.won && !practice) await finish();
}
function tabs(options) {
  return (
    '<div class="tabs">' +
    options
      .map(
        ([id, label]) =>
          '<button id="' +
          id +
          '" aria-pressed="' +
          (period === id) +
          '">' +
          label +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}
function portrait(icon) {
  // Older leaderboard entries stored the original Whistle emoji.
  if (icon === "🎵") icon = icons.whistle;
  const ids = Object.keys(names);
  const row = Math.max(
    0,
    ids.findIndex((id) => icons[id] === icon),
  );
  return (
    '<span class="portrait" role="img" aria-label="' +
    esc(names[ids[row]]) +
    '" style="--row:' +
    row +
    '"></span>'
  );
}
function playerName(row) {
  const name = esc(row.name);
  return row.simulated
    ? '<span title="Simulated player">' +
        name +
        '<span class="pixelLabel"> (simulated player)</span></span>'
    : name;
}
function table(rows, shame = false, long = false) {
  return rows.length
    ? "<table><thead><tr><th>Rank</th><th>Player</th>" +
        (long ? "<th>Wins</th>" : "<th>Tries</th>") +
        (shame ? "" : "<th>Points</th>") +
        "</tr></thead><tbody>" +
        rows
          .map(
            (x) =>
              '<tr class="' +
              (x.me ? "mine" : "") +
              '"><td>' +
              x.rank +
              "</td><td>" +
              portrait(x.icon) +
              " " +
              playerName(x) +
              (x.me ? " (you)" : "") +
              "</td>" +
              "<td>" +
              (long ? x.games : x.tries) +
              "</td>" +
              (shame ? "" : "<td>" + x.points + "</td>") +
              "</tr>",
          )
          .join("") +
        "</tbody></table>"
    : "<p>" +
        (shame ? "Nobody is stuck yet." : "No finishes yet. Be the first!") +
        "</p>";
}
function fitPreview() {
  const rows = [...app.querySelectorAll("tbody tr")];
  for (const row of rows) row.hidden = false;
  // Reserve the actual space used by both buttons and the community link.
  let excess = app.getBoundingClientRect().bottom - window.innerHeight;
  const heights = rows.map((row) => row.getBoundingClientRect().height);
  for (let i = rows.length - 1; i >= 0 && excess > 0; i--) {
    rows[i].hidden = true;
    excess -= heights[i];
  }
}
async function summary() {
  app.hidden = false;
  try {
    const data = await api("scores", { period: "day", offset: 0 });
    app.innerHTML =
      "<h1>Invisible Maze</h1>" +
      (state.current ? '<button id="today">Play today’s maze</button>' : "") +
      "<h2>Today’s top players</h2>" +
      table(data.rows) +
      '<button id="full">Full leaderboard</button>' +
      communityLinks();
    bind("full", openRankings);
    bind("today", () =>
      local ? location.assign(state.current) : navigateTo(state.current),
    );
    wireCommunity();
  } catch {
    app.innerHTML =
      '<p>Could not load today’s leaders.</p><button id="retry">Retry</button>';
    bind("retry", summary);
  }
  letterControls(app);
  fitPreview();
  window.addEventListener("resize", fitPreview);
}
// Keep each list in place as more rows load, including the unfinished list.
function fillList(root, key, data) {
  const rows = [...data.rows];
  function render() {
    root.innerHTML =
      table(rows, key === "shame", ["week", "month"].includes(key)) +
      (rows.length < data.total
        ? '<button class="more">Show more</button>'
        : "");
    letterControls(root);
    const more = root.querySelector(".more");
    if (!more) return;
    more.onclick = async () => {
      more.disabled = true;
      try {
        const next = await api("scores", { period: key, offset: rows.length });
        rows.push(...next.rows);
        data = next;
        render();
      } catch {
        more.disabled = false;
        more.textContent = "Try again";
      }
    };
  }
  render();
}
async function scores() {
  const token = ++sequence;
  const daily = period === "day";
  let data, unfinished;
  try {
    [data, unfinished] = await Promise.all([
      api("scores", { period, offset: 0 }),
      daily ? api("scores", { period: "shame", offset: 0 }) : null,
    ]);
  } catch {
    if (token !== sequence) return;
    panel.innerHTML =
      '<p>Could not load rankings.</p><button id="retryRanks">Retry</button>';
    bind("retryRanks", scores);
    letterControls(panel);
    return;
  }
  if (token !== sequence || !panel.open) return;
  panel.innerHTML =
    (data.simulated ? "<h1>Playtest rankings</h1>" : "<h1>Leaderboards</h1>") +
    tabs([
      [
        "day",
        state.post.kind === "daily" && state.post.date < state.today
          ? "Maze day"
          : "Today",
      ],
      ["week", "Week"],
      ["month", "Month"],
    ]) +
    '<div role="region" aria-label="Player rankings">' +
    (data.archivedDate
      ? "<small>Winners for " + data.archivedDate + " (UTC)</small>"
      : "") +
    '<div id="rankedList"></div>' +
    (data.me
      ? '<div class="personal">You · #' +
        data.me.rank +
        " · " +
        (daily ? data.me.tries + " tries · " : "") +
        data.me.points +
        " points" +
        "</div>"
      : "") +
    (daily
      ? "<small>Fewest tries wins. Equal tries share a rank.</small>" +
        '<section id="unfinished" aria-labelledby="wallTitle"><h2 id="wallTitle">Wall of Shame</h2>' +
        '<small>Today’s unfinished mazes · Most tries first</small><div id="unfinishedList"></div></section>'
      : "<small>Par minus tries, minimum 1 point. Easy 10 · Medium 30 · Hard 50. Weeks start Monday UTC.</small>") +
    "</div>";
  fillList($("rankedList"), period, data);
  if (daily) fillList($("unfinishedList"), "shame", unfinished);
  letterControls(panel);
  panel.scrollTop = 0;
  for (const id of ["day", "week", "month"])
    bind(id, () => {
      period = id;
      return scores();
    });
}
function wireShare(r) {
  bind("share", async (event) => {
    const button = $("share");
    button.disabled = true;
    notice.textContent = "";
    try {
      const text = share(state.post, r);
      // Replays and guests have no saved result to post as a verified Reddit reply.
      if (practice) {
        const message = text + "\n" + state.post.url;
        if (navigator.share) {
          try {
            await navigator.share({ text: message });
            return;
          } catch (error) {
            if (error.name === "AbortError") return;
          }
        }
        try {
          await navigator.clipboard.writeText(message);
          notice.textContent = "Result copied.";
          setTimeout(() => {
            if (notice.textContent === "Result copied.")
              notice.textContent = "";
          }, 2500);
        } catch {
          const dialog = document.createElement("dialog");
          dialog.innerHTML =
            '<label>Copy your result<br><textarea readonly rows="5" cols="26"></textarea></label><form method="dialog"><button>Done</button></form>';
          const field = dialog.querySelector("textarea");
          field.value = message;
          dialog.addEventListener("close", () => dialog.remove(), {
            once: true,
          });
          document.body.append(dialog);
          dialog.showModal();
          field.select();
        }
        return;
      }
      if (!local && !(await canRunAsUser(event)))
        throw Error("Allow Reddit comment access to share your result.");
      await api("share", { text });
      state.shared = true;
      button.classList.add("shared");
      button.replaceChildren("Shared");
      button.disabled = true;
      letterControls($("finishBanner"));
    } catch (e) {
      notice.textContent = e.message;
      setTimeout(() => {
        if (notice.textContent === e.message) notice.textContent = "";
      }, 5000);
    } finally {
      button.disabled = !practice && state.shared;
    }
  });
}
async function init() {
  state = await api("state");
  document.documentElement.style.setProperty(
    "--hue",
    String(themes[themeIndexFor(state.post.seed)]),
  );
  local ||= state.preview === true;
  if (expanded) {
    app.hidden = true;
    return showRankings();
  }
  storageKey = "moves:" + state.post.id + ":" + state.user;
  try {
    queue = JSON.parse(localStorage.getItem(storageKey) || "[]");
  } catch {}
  const restoring = main && queue.length > 0;
  if (restoring) {
    await flush();
    if (queue.length) {
      app.textContent = "Restoring saved moves…";
      setTimeout(() => location.reload(), 3000);
      return;
    }
  }
  const url = new URL(location.href);
  const replay = url.searchParams.has("practice");
  if (replay) {
    url.searchParams.delete("practice");
    history.replaceState(null, "", url);
  }
  if (state.post.kind === "board") return summary();
  return play(replay);
}
init().catch((e) => {
  app.textContent = "Could not open the maze. " + e.message;
});
