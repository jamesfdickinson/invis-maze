# Invisible Maze Daily

Reach the flag without seeing the walls. Everyone gets the same maze each day. How few tries can you manage?

## How to play

The maze opens silently in the daily post. Start moving immediately or tap Play in the title bar to hear the route. Tap a direction on the board, use the arrow pad, or press the arrow keys or WASD. A wall sends you back to the start and adds one try. Remember the turns that worked. Step on the eye for a brief look at the walls once per try. While avatars remain locked, every maze number divisible by three has a gold chest. Bring the chest to the flag without crashing to unlock another character. Tap your portrait to switch characters.

The finish panel shows four leaders in portrait and up to ten in landscape, ranked by fewest tries. The result shows your avatar and try count. Hover over it for the maze number. Older daily posts show their own winners. The development subreddit mixes ten temporary sample players into the displayed rankings without saving their scores. Only the full rankings open in an expanded window. The maze and rankings share a palette. Unlocks select the next player while the solved trail keeps its original character. The pinned post also opens rankings at any time.

Signed-in players enter today's public unfinished board on their first move. Closing the game leaves the run there. Reopen the same post to resume. Finishing moves you to Winners automatically. Sharing is optional. For saved finishes, **Share** posts under the daily results comment or directly on a numbered maze. Reddit may ask for permission. Guests and replays can share or copy the displayed result without changing the saved score.

## Moderator archive

Choose **Add missing mazes for the previous 7 days** from the subreddit menu to publish missing daily posts for the seven completed UTC dates. Jobs run about 30 seconds apart, oldest first. Reddit timestamps each new post when published. The title identifies its maze date. Dates before Maze #1 use YYYYMMDD as their number. Archived chest mazes can unlock avatars and leave current rankings unchanged.

## Rankings

The finish screen links to the community so players can use Reddit’s own Join button. Both builds link to r/InvisibleMaze.

One ranked finish per account per UTC day. Daily winners rank by fewest tries. For weekly and monthly totals, earn par minus tries, with a minimum of one point. Par is 10 for easy, 30 for medium and 50 for hard. Week (Monday through Sunday) and calendar month totals reward repeat play. Fewer tries break point ties. Equal results share rank. The Wall of Shame lists only today's unfinished runs, most tries first. Old posts, replays, guests and moderator bonus mazes are practice. A finish received after midnight is practice.

## Moderator guide

Installation creates the daily post and a persistent pinned leaderboard. The scheduler runs at midnight UTC and checks again at 00:15. The subreddit moderator menu can create a numbered maze, recover today's daily post, or create and pin the leaderboard. Repeating the daily or board action reuses its post. Leave the app's pinned results comment in place.

**Create numbered maze post** creates an unranked game. Titles start at **Invisible Maze #10001** and count up independently of the daily series. The number is the seed passed to the shared 8×8 maze generator, so the same generator can recreate the map from the title.

## Development

Use Node 22.18+ and npm. From here run `npm ci --prefix ../game` and `npm ci`, then:

- `npm run build` builds the standalone game and bundles the Reddit client and server. The wrapper consumes the built HTML, CSS and credits and imports the same game and maze modules. All Reddit code lives here.
- `npm test` checks scoring, replay validation, scheduling and replies.
- `npm run test:browser` exercises both builds in installed Chrome.
- `npm run preview` starts a loopback demo with in-memory accounts, posts and comments. Open http://127.0.0.1:4178/ or /?post=t3_1 for the board. Restarting resets the demo.
- For phone testing on trusted Wi-Fi, run `npm run preview -- --host 192.168.1.253` using the computer’s current LAN address. Open the printed URL on your phone. Everyone using that preview shares one simulated player. Replies stay local.
- `npm run login` authenticates Devvit. `npm run dev` targets only r/InvisibleMazeDev. Restart after changing HTML, CSS from the standalone game, or branding.
- Only when ready for public players, `npm run deploy` uploads a private version and installs it in r/InvisibleMaze. This creates posts and enables scheduling. Broad publication is separate.

## Data and credits

Devvit Redis stores per-community post IDs, seeds, Reddit user IDs, names, progress, player unlocks, scores and share receipts. The browser buffers unsent moves locally when available. The server replays moves and computes scores. As in other client-rendered puzzles, someone inspecting the client can discover the solution. Reddit Devvit Journeys records game readiness, the first move, the first wall hit, solution milestones and completion with points. Local previews skip tracking. No third-party analytics. Public comments can be deleted through Reddit. Contact the community moderators about saved data.

Run `npm run icon` in the game folder to copy `images/invisible-maze-devpost.png` from the repository root to `game/public/icon.png` and `images/icon.png`. Each Reddit build inherits the built icon and generates `branding/community.png`, `branding/app.png` and a circular preview. Upload the community PNG when updating subreddit appearance.

The app includes adapted CC BY-SA 3.0 animal recordings. See cat-credit.txt and dog-credit.txt in the built client for creators, source links and license details.

## Hackathon

This port adds a shared daily maze, cross-device progress, scheduled interactive posts, two community boards and optional result replies. See SUBMISSION.md for the entry checklist.
