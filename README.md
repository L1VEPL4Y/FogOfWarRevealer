# Fog of War Revealer

A companion app for Dungeons & Dragons: show a battle map on a screen lying on the table, and let the
Dungeon Master reveal it bit by bit.

- **DM screen** (`/`): upload maps, paint the fog away (or back), and steer what the players see.
- **Player screen** (`/player`): shows the map under the fog. Open it in a second window on the table
  display and make it full screen.

## Running it

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173 for the DM screen. Click the arrow button in the top right corner (**Open the player screen in a new window**), drag the
window to the table display, then double-click it (or press **F**) for full screen.

For game night, use the production build. It is faster and starts at http://localhost:3000:

```bash
npm run build
npm start
```

Uploaded maps and their fog are saved in the `data/` folder, so nothing is lost when the server or the
browser restarts. Set `FOG_DATA_DIR` to keep them somewhere else. The server only listens on this computer
by default; set `HOST=0.0.0.0` to reach it from other devices on your network (for example a tablet).

## Using it

The drawing tools are in the bar on the left. Each one either reveals or hides, depending on the eye
buttons below them.

| Action                               | How                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| Brush                                | **B**, then drag; size with the slider or **[** and **]**                                 |
| Rectangle / ellipse                  | **M** / **O**, then drag; hold **Shift** for a square or circle                           |
| Lasso                                | **L**, then drag around an area                                                           |
| Polygon                              | **P**, click the corners; double-click, **Enter** or click the first corner to finish     |
| Reveal or hide with the tools        | **R** / **E**, or **X** to switch                                                         |
| Pan / zoom the DM view               | right- or middle-drag, hold **Space**, or the hand tool (**H**); scroll wheel             |
| Move / zoom the player screen        | player tool (**V**): drag, scroll to zoom                                                 |
| Center players on your view, fit map | buttons in the top right                                                                  |
| Grid                                 | **G** or the grid button; set the square size with the slider, line it up with the arrows |
| Save / load a mask                   | **Masks** button: save the current fog under a name, click a saved one to load it         |
| Black out the player screen          | **Shift+B**                                                                               |
| Undo                                 | **Ctrl+Z** (also undoes loading a mask)                                                   |

The player screen can also be panned (drag) and zoomed (scroll) directly with the mouse; the DM screen
follows along. Each map keeps its own fog, grid, saved masks and player-screen position, so you can switch
between maps freely. The grid only shows on the player screen where the map is revealed. Masks can also be
downloaded as PNG files and imported again (including masks saved by older versions).

## How it works

- **SvelteKit + Svelte 5** for the two pages, **Tailwind** for styling, plain **Canvas 2D** for drawing.
- A small Node server (`server/`) holds the shared state and talks to both pages over one **WebSocket**.
  It runs inside Vite during development and next to SvelteKit's handler in production (`server/prod.ts`).
- The fog is stored as a list of operations (brush strokes, shapes, "reveal all"/"hide all", imported
  and loaded masks).
  Both screens replay the same list onto a canvas, so they always match, undo is just removing the last
  operation, and strokes appear on the player screen while the DM is still drawing.

Useful commands: `npm run check` (types), `npm run lint`, `npm test`.
