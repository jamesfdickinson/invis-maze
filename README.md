# Invisible Maze

[Play Invisible Maze](https://jamesfdickinson.github.io/invis-maze/)

The standalone browser game lives in `game/`. The [Reddit app](reddit/README.md) has its own build and deployment process.

## Run locally

```sh
cd game
npm ci
npm run dev
```

Run `npm run build` from the same directory to generate `game/dist/`, then `npm run preview` to try the production build.

GitHub Actions publishes that directory to GitHub Pages when the game or its workflow changes on `main`. You can also run the workflow manually.
