# Invisible Maze Daily

Reach the flag without seeing the walls. Everyone gets the same maze each day. How few tries can you manage?

## How to play

Open a daily post and choose **Play maze**. Tap a direction on the board, use the arrow pad, or press the arrow keys or WASD. A wall sends you back to the start and adds one try. Remember the turns that worked. Step on the eye for a brief look at the walls once per try. Listen to the musical hint for the route. Bring a treasure chest to the flag without crashing to unlock another character. Tap your portrait to switch characters.

Signed-in players enter today's public unfinished board on their first move. Closing the game leaves the run there. Reopen the same post to resume. Finishing moves you to Winners automatically. Sharing is optional. Preview a short character emoji and try count, then confirm to reply as yourself under the pinned results comment.

## Rankings

One ranked finish per account per UTC day. Earn 101 minus tries, with a minimum of one point. Week (Monday through Sunday) and calendar month totals reward repeat play. Fewer tries break point ties. Equal results share rank. The Wall of Shame lists only today's unfinished runs, most tries first. Old posts, replays, guests and moderator bonus mazes are practice. A finish received after midnight is practice.

## Moderator guide

Installation creates the daily post and a persistent pinned leaderboard. The scheduler runs at midnight UTC and checks again at 00:15. The subreddit moderator menu can create a fresh bonus practice post, recover today's daily post, or create and pin the leaderboard. Repeating the daily or board action reuses its post. Leave the app's pinned results comment in place.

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

Devvit Redis stores per-community post IDs, seeds, Reddit user IDs, names, progress, player unlocks, scores and share receipts. The browser buffers unsent moves locally when available. The server replays moves and computes scores. As in other client-rendered puzzles, someone inspecting the client can discover the solution. No external analytics. Public comments can be deleted through Reddit. Contact the community moderators about saved data.

Artwork comes from the original Invisible Maze sprite sheet. The app includes adapted CC BY-SA 3.0 animal recordings. See cat-credit.txt and dog-credit.txt in the built client for creators, source links and license details. The community icon is branding/community.png. The app listing uses branding/app.png.

## Hackathon

This port adds a shared daily maze, cross-device progress, scheduled interactive posts, two community boards and optional result replies. See SUBMISSION.md for the entry checklist.

