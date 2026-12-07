import "./client.css";
import { navigateTo, requestExpandedMode } from "@devvit/web/client";
import { share, points } from "../server/rules.js";
const $ = (id) => document.getElementById(id),
  app = $("app"),
  notice = $("notice"),
  main = document.querySelector("main");
let local =
  location.hostname === "localhost" || location.hostname === "127.0.0.1";
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
let state,
  period = "day",
  offset = 0,
  playing = false,
  practice = false,
  sequence = 0,
  bar,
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
    if (state.run.won && bar) {
      await profileWrites;
      await finish();
    }
  } catch (e) {
    if (e.message.includes("Run changed")) {
      queue = [];
      saveQueue();
      if (bar) bar.hidden = true;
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
function finish() {
  period = "day";
  offset = 0;
  return scores();
}
function countdown() {
  const el = $("time");
  if (!el) return;
  const left = Date.parse(state.today) + 86400000 - Date.now();
  el.textContent =
    left <= 0
      ? "A new maze is available. Reopen for today’s challenge."
      : "Next maze in " +
        new Date(left).toISOString().slice(11, 19) +
        " · Midnight UTC";
}
function currentButton() {
  return state.current && state.current !== state.post.url
    ? '<button id="today">Play today’s maze</button>'
    : "";
}
function wireToday() {
  bind("today", () =>
    local ? location.assign(state.current) : navigateTo(state.current),
  );
}
function home() {
  sequence++;
  playing = false;
  app.hidden = false;
  const p = state.post,
    ranked = p.kind === "daily" && p.date === state.today && state.user;
  app.innerHTML =
    '<img src="./icon.png" alt=""><div class="tag">' +
    (ranked ? "Daily challenge #" + p.number : "Unranked practice") +
    '</div><h1>Invisible Maze</h1><p>Reach the flag through invisible walls. A hit sends you back. Step on the eye for a glimpse.</p><button class="primary" id="play">' +
    (state.run.rev && !state.run.won
      ? "Resume · Try " + state.run.tries
      : "Play maze") +
    '</button><button id="scores">Leaderboards</button> ' +
    currentButton() +
    "<p><small>" +
    (ranked
      ? "Your username and tries appear on today’s board after your first move."
      : !state.user
        ? "Sign in for ranked play."
        : "Practice won’t affect rankings.") +
    '</small></p><small id="time"></small>';
  countdown();
  wireToday();
  bind("scores", scores);
  bind("play", (e) =>
    local
      ? location.assign("/play.html" + location.search)
      : requestExpandedMode(e, "play"),
  );
}
function showGame() {
  sequence++;
  playing = true;
  main.hidden = false;
  app.hidden = true;
  bar.hidden = false;
}
async function play() {
  if (bar) return showGame();
  practice = !state.user || state.run.won;
  bar = document.createElement("div");
  bar.id = "bar";
  bar.innerHTML =
    "<span>" +
    (practice || state.post.date !== state.today || state.post.kind !== "daily"
      ? "Practice"
      : "Daily #" + state.post.number) +
    ' · Tap or use arrows</span><button id="ranks">Scores</button>';
  main.before(bar);
  bind("ranks", scores);
  showGame();
  const { start } = await import("../../../game/src/game.js");
  await start({
    seed: state.post.seed,
    singleMaze: true,
    debugControls: false,
    paused: () => !playing,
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
    onProgress: track,
    onWin: (r) => {
      if (practice) {
        state.practiceTries = r.tries;
        finish();
      }
    },
    onContinue: scores,
  });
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
          (id === "winners" ? period !== "shame" : period === id) +
          '">' +
          label +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}
async function scores() {
  const token = ++sequence;
  playing = false;
  if (main) main.hidden = true;
  if (bar) bar.hidden = true;
  app.hidden = false;
  const shame = period === "shame",
    long = !shame && period !== "day",
    r = state.run;
  const result = state.practiceTries || (!practice && r.won && r.tries);
  const canShare = r.won && r.ranked && !practice;
  let data;
  try {
    data = await api("scores", { period, offset });
  } catch {
    if (token !== sequence) return;
    app.innerHTML =
      '<p>Could not load rankings.</p><button id="retry">Try again</button>';
    bind("retry", scores);
    return;
  }
  if (token !== sequence) return;
  const summary = result
    ? '<div class="result"><div class="tag">Maze cleared</div><h2>' +
      result +
      (result === 1 ? " try" : " tries") +
      (canShare ? " · " + points(result) + " points" : " · Practice") +
      "</h2>" +
      (canShare
        ? state.shared
          ? "Result shared"
          : '<button id="share">Share result</button>'
        : "") +
      "</div>"
    : "";
  app.innerHTML =
    summary +
    "<h1>Leaderboards</h1>" +
    currentButton() +
    " " +
    (state.post.kind === "board"
      ? ""
      : '<button id="back">' +
        (result
          ? "Play again for practice"
          : main
            ? "Resume maze"
            : "Back to maze") +
        "</button>") +
    tabs([
      ["winners", "Winners"],
      ["shame", "Wall of Shame"],
    ]) +
    (shame
      ? "<p>Today’s unfinished mazes · Most tries first</p>"
      : tabs([
          ["day", "Today"],
          ["week", "Week"],
          ["month", "Month"],
        ])) +
    (data.rows.length
      ? "<table><thead><tr><th>Rank</th><th>Player</th>" +
        (long ? "<th>Wins</th>" : "") +
        "<th>Tries</th>" +
        (shame ? "" : "<th>Points</th>") +
        "</tr></thead><tbody>" +
        data.rows
          .map(
            (x) =>
              '<tr class="' +
              (x.me ? "mine" : "") +
              '"><td>' +
              x.rank +
              "</td><td>" +
              x.icon +
              " " +
              esc(x.name) +
              (x.me ? " (you)" : "") +
              "</td>" +
              (long ? "<td>" + x.games + "</td>" : "") +
              "<td>" +
              x.tries +
              "</td>" +
              (shame ? "" : "<td>" + x.points + "</td>") +
              "</tr>",
          )
          .join("") +
        "</tbody></table>"
      : "<p>" +
        (shame ? "Nobody is stuck yet." : "No finishes yet. Be the first!") +
        "</p>") +
    (offset ? '<button id="prev">Previous</button>' : "") +
    (offset + 25 < data.total ? '<button id="next">Next</button>' : "") +
    (data.me
      ? '<div class="personal">You · #' +
        data.me.rank +
        " · " +
        data.me.tries +
        " tries" +
        (shame ? "" : " · " + data.me.points + " points") +
        "</div>"
      : "") +
    "<p><small>" +
    (shame
      ? "Finish to leave this board."
      : "101 minus tries, minimum 1 point. First finish counts. Weeks start Monday. All times UTC.") +
    '</small></p><button id="refresh">Refresh</button> <small id="time"></small><dialog id="confirm"></dialog>';
  countdown();
  wireToday();
  bind("refresh", scores);
  bind("back", (e) => {
    if (!result) return main ? showGame() : home();
    if (!main)
      return local
        ? location.assign("/play.html" + location.search)
        : requestExpandedMode(e, "play");
    location.reload();
  });
  for (const id of ["winners", "shame", "day", "week", "month"])
    bind(id, () => {
      period = id === "winners" ? "day" : id;
      offset = 0;
      return scores();
    });
  for (const id of ["prev", "next"])
    bind(id, () => {
      offset += id === "prev" ? -25 : 25;
      return scores();
    });
  bind("share", () => {
    const text = share(state.post, r),
      dialog = $("confirm");
    dialog.innerHTML =
      "<h2>Share your result?</h2><p>This public reply will appear under the pinned results comment as u/" +
      esc(state.name || "your account") +
      ".</p><p>" +
      esc(text) +
      '</p><button id="cancel">Cancel</button> <button id="send">Post reply</button><p id="error"></p>';
    dialog.showModal();
    bind("cancel", () => dialog.close());
    bind("send", async () => {
      $("send").disabled = true;
      try {
        await api("share", { text });
        state.shared = true;
        dialog.close();
        await scores();
      } catch (e) {
        $("error").textContent = e.message;
        $("send").disabled = false;
      }
    });
  });
}
async function init() {
  state = await api("state");
  local ||= state.preview === true;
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
  setInterval(countdown, 1000);
  // After a win the inline post opens on results. Its only launch action
  // is a practice replay. A recovered finish should still show its result.
  if (state.post.kind === "board" || (state.run.won && (!main || restoring)))
    return scores();
  if (main) return play();
  home();
}
window.addEventListener("focus", async () => {
  if (!main && state) {
    state = await api("state");
    if ($("confirm")?.open) return;
    if (state.run.won || state.post.kind === "board" || $("refresh"))
      await scores();
    else home();
  }
});
init().catch((e) => {
  app.textContent = "Could not open the maze. " + e.message;
});
