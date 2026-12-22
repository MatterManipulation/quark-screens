---
name: screens
description: Use when the person wants screens designed, mocked up or prototyped (an app, a website page, a flow, onboarding, empty, loading and error states, where each button leads), wants a design matched to a picture or a real app, wants to click through a flow, or attaches a Screens design. Use it instead of writing HTML mockups or drawing in another tool.
---

# Screens

A design file holds pages of screens. Each screen is a tree of layers (`frame`, `text`, `icon`, `image`, `vector`, `field`, `progress`, `dots`, `chart`, `switch`, `slider`, `segmented`, `canvas`, `instance`); states store only what differs. Tokens hold colours, type and sizes per mode (light, dark). Links move between screens and states on press, timer (`after`) or named `event` with optional `transition` (`instant`, `fade`, `push`, `sheet`, `modal`, `pop`).

## Order of calls

1. `matter_screens_list`, or `matter_screens_create` (`title`, `start`: `neutral` | `editorial` | `botanical` | `technical` | `glass` | `minimal` | `matter` | `android` | `empty`). Starts with one blank `screen-1`.
2. `matter_screens_kit` with no topic first; then only the topic you need, using `query` to filter.
3. `matter_screens_outline` (`layers` per screen), then `matter_screens_read` one screen or subtree before editing.
4. `matter_screens_edit`: one checked batch per change (whole screens or subtrees at once; all or nothing).
5. `matter_screens_look` before calling anything done: check `state: "all"` and `mode: "all"` (`detail: true` or `layer` for small text), plus `against: true` when references are pinned (`cursor` pages facts; `refNotes` marks moving areas). `boxes: true` lists the layers' drawn boxes (drawn on the reference with `against`). Fix measured and visual issues.
6. `matter_screens_try` for routes, checks and findings; `kind` lists one kind of finding.
7. `matter_screens_replay` to list or run recorded journeys.
8. `matter_screens_feedback` for the person's notes (`picture` attaches a crop; use `resolve` after a direct edit, or `reply` with `fix: true` when you have a waiting proposal).
9. `matter_screens_export` for a PNG/WebP still, a `.screens` file or a code packet from an accepted Version.
10. `matter_screens_show` once to present the playable card (edit tools already show it).
11. `matter_screens_file` renames or duplicates a file, or restores one from Deleted (`matter_screens_list` with `deleted: true` lists them); a title names one file. A duplicate copies the file as accepted, with its linked libraries; a waiting change stays with the original. `matter_screens_delete` moves a file to Deleted once the person confirms.

## Traps

- Use tokens (`{color.text}`, `{type.title}`) over raw values so every mode stays right.
- States store deltas: add a state with `state`, then send only the changes that name it.
- Keep layer IDs stable; target existing IDs rather than rebuilding a screen for one tweak.
- Project assets (`op asset`) take PNG, JPEG, WebP, GIF, safe SVG or WOFF2 fonts; reference pictures (`refs` by `state/mode`) take PNG, JPEG or WebP. Unfilled `image` slots can carry a `prompt` brief until generated/attached.
- Multi-outcome presses use `label` (choices); external steps use `event` links.
- Lists use `op data` samples + `repeat` frames + `{data.field}` placeholders; check `look` with `data: "long"`.
- Repeated parts belong in components (`kit components`); responsive screens use `breakpoints` + `widths` + `set` with `at` (`look` with `width: "all"`).
- A shared design system is another file linked as a library: `op link_library` pins one of its saved Versions; its components and motions draw as `<kit>.<id>`, its tokens join the file's (local wins). `outline` lists `libraries` (`latestRev`) and the linked components placed here (`components: true`: all); link again with a newer `version` to update, `op unlink_library` to copy what is used in and drop it.
- Live motion (`kit motions`): `op motion` adds a sandboxed WebGL2/Canvas module (`export default mount(canvas, initial, kit)`); a `canvas` layer plays it by `motion` ID with `params`. It plays live where people look (a hovered or selected screen, Components, Try it, Compare), shows a still elsewhere, and `look` captures that still and reports compile, init and frame errors as problems.
- Bulk changes: `outline` with `find`, then `op replace`. Rollback: `outline` with `versions: true`, then `op restore` first in a batch.
- Edits apply directly (Undo while open, Versions always); pass `base` to merge (conflicting edits wait as a proposal), or `boundary` to stage the edit as a proposal. To offer one change for the person to judge, pass `story`: a line per changed screen or component with a short `title` and what to `look` at in one short sentence under 100 characters (`state`, `mode`, `layer` frame the picture). They answer card by card (Keep, Almost with a comment, Not this) and you are told, with every comment they write; Almost cards stay in your change to revise. Pass `option` for two or three directions to pick from. While your change waits, your edits add to it (`outline` says so); `op take_back` alone withdraws it, or one option. Explain changes in plain words and never show raw IDs.
