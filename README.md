# Screens

Design an app's screens with your agent, in any visual style, play them, review them and hand them over as code.

Ask your agent for a flow ("the sign-in for my plant-watering app, light and dark") or point it at a picture to match. It writes real layout — flexbox, CSS Grid, stacked fills and gradients, procedural grain, inline safe vectors, editable charts, bundled and custom WOFF2 fonts, light/dark tokens and subtle motion. You see every screen on one board, change anything by hand, and press **Try it** to use the flow as a person would: animated transitions (fade, push, sheet, modal, pop), live toggles/sliders/segmented controls, timed steps and external events.

![The board: every screen of a plant-watering app side by side, with the inspector on the right](screenshots/board.png)

## What you can do

- **Work together on one file.** Pages of screens, each with its states (empty, loading, failed) kept as small differences, and screens that adapt across breakpoints. Routine agent edits land directly on the board (with **Undo** while open and automatic **Versions** always); when an agent offers a change for you to judge, you **Review** it in the chat or on the board as a deck of cards, one per screen or component: what changed and what to look at in the agent's words, Before and After in the same place, and **Not this**, **Almost** or **Keep**. Each answer can carry a comment for the agent that offered the change; Almost needs one. When it offers two or three directions (`option`), **Compare** shows now and proposed side by side so you pick one; a change that clashes with your own edits asks which side to keep.
- **Edit by hand.** Start from eight curated design directions (`neutral`, `editorial`, `botanical`, `technical`, `glass`, `minimal`, `matter`, `android`) and tune Palette, Font pairing, Corners and Density live in one undoable step. Click any layer to drag, resize, rotate, nudge with arrow keys, double-click words to type in place, or style runs with Ctrl+B / Ctrl+I. The inspector covers layout, grid, size, multi-layer fills and visual gradients, strokes, corners, shadow presets, drop shadows, glass blur/saturation, grain, blend modes, charts, controls, motion and type; with nothing selected, the right panel shows **Style** dials, **Brief**, **Assets** grid (upload PNG, JPEG, WebP, GIF, SVG and custom WOFF2 fonts), and **Tokens**. **Inspect** shows distances, token chains and copyable CSS.
- **Build a system.** Reusable components with slots, variants, text/icon/toggle props and overrides; per-mode pictures and shadows; sample data for repeating lists (none, one, many, long); and custom checks ("the Retry button is visible when the load failed") that **Try it** runs.
- **Match a reference.** Pin a picture to a screen and state; the agent's `look` sets the design beside it, measures per-layer offsets and colours, distinguishes layout/colour defects from font rasterization differences, and flags contrast or clipping issues.
- **Review anywhere.** Leave a note on a layer, a region or a played step — on the board, in the chat card, or on your phone from a shared review. Your agent reads the notes, replies, and resolves them.
- **Carry and hand off.** Export a PNG or WebP still (1× or 2×), a portable `.screens` archive you can share or reopen cleanly (with Deleted recovery and safety copies), or a code packet for whoever builds it: React and CSS from the same layout the board draws, W3C/CSS/Android/iOS tokens, assets, and your recorded Try-it journeys as Playwright tests.

![Try it: the app played at its real size, with what moves it on below](screenshots/try-it.png)

![A shared review on a phone: the design at its real size with a note pinned on one row](screenshots/phone-review.png)

## For agents

Screens gives an agent sixteen tools: `list`, `create`, `file`, `delete`, `outline`, `read`, `kit`, `tokens`, `edit`, `look`, `try`, `replay`, `feedback`, `export`, `show` and `save_version`. What you do to a file in the window, an agent can do too: rename, duplicate, restore from Deleted, and delete, which always asks you first. An agent can take back a change it offered; Screens says so on the board while you have it open, and Matter notifies you when you are elsewhere. Its skill, `screens`, documents the workflow: read only the `kit` topics you need (with `query` filtering), edit in whole checked batches, `look` at every state in both modes before finishing, and answer review notes.

![An agent's options waiting in Compare: the screen now and proposed side by side, the token it changed below, with Keep and Discard](screenshots/compare.png)

## What's inside

- Fonts: Instrument Sans, Instrument Serif, Inter, DM Sans, Plus Jakarta Sans, Newsreader, Outfit, Bricolage Grotesque, Roboto, Geist Mono, JetBrains Mono, Fraunces and Space Grotesk (SIL Open Font License 1.1).
- Icons: Lucide (ISC / Feather MIT) and Matter's own glyphs (MIT).
- Archives: fflate (MIT).
- Token files for web, Android and iOS: Style Dictionary (Apache-2.0).
- See `LICENSE` (MIT) and `THIRD-PARTY-NOTICES.md` for full licences.
