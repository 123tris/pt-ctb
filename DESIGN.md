# PT Catch design guide

How ptcatch.com looks, reads and behaves, written so changes stay consistent. It is grounded in
[Unity Editor Foundations](https://www.foundations.unity.com/) and adapted to a small, dark community website.

**How to use it:**
- Read §1.
- Use §2–§12 while building.
- Run §13 before committing UI, and `node tools/design-check.mjs`: it reads the styles and the page markup and
  lists what breaks the rules a program can check (sizes, radii, colours, glass, glows, pills, emoji). `npm test` runs
  it, so those fail there. An exception is written in its `ALLOW` list with the reason, never switched off in place.
- §14 lists where the code still breaks the guide; fix those when you're in the file anyway.

Tokens and classes named here are the real ones, in `assets/css/site.css`, `assets/css/ambience.css`,
`assets/css/tile.css` (the Tile theme: §1, Two themes) and `assets/js/core/ui.js` (`web/src/ui/page.ts` in the new
client). A feature may keep its styles beside its code, as
the Top 10 does (`web/src/ui/top10-style.ts`), but they are the same system: the same tokens, the same components
(§9, "Use the piece that exists"), and the same check.

**Already decided by the user.** The guide builds on these and never overrides them:
- English, with European Portuguese (pt-PT) as the visitor's choice (EN / PT at the end of the nav).
- Two themes the visitor picks between, Classic and Tile (§1, Two themes). Classic is what a first visit shows, and
  the values this guide quotes are Classic's. Tile changes values, never rules.
- Dark, flat and sleek, with small radii (Tile's corners are square).
- The Rosa accent (Classic's `--accent: #ff6b89`), with one job per colour. In Tile rosa is "you" and sun yellow acts.
- The Dan ladder glyphs are the mark, with faint gold for the named stages.
- The Unbounded "PT Catch" wordmark. Fonts are self-hosted.
- Background tiles only in the side margins, with grain and no glows.
- Rank-first stat tiles, sentence-case labels, fewer boxes. Less is more.
- A star-range slider with a single Rosa fill.
- The "legend" and "inactive" tags keep a small outline, centred on the name.
- Challenges' four modes are tabs, each with its live figure, not cards.

---

## 1. Principles

These adapt Foundations' usability principles (*Getting Started*: users first, driving alignment, authentically
Unity) and its visual rules (*Color Palette*, *Content Organization*, *Interactions*).

1. **Players first.** Every view answers a player's question: where do I stand, who's ahead, what's new, what can I
   play. Data comes before decoration and before explanation.
2. **One vocabulary.** Reuse the tokens and helpers (`stat()`, `scoreRow()`, `tabs()`, `chipGroup()`, `pageHead()`)
   instead of one-offs. Foundations' shared language for designers and engineers is, here, `site.css` and `ui.js`.
3. **A box means an object.** In Foundations a container signals that something can be clicked, dragged or acted on
   as a group. Group everything else with space, a hairline and a heading.
4. **One job per colour.** Keep the palette small and muted, and never let colour be the only signal.
5. **One loud thing per view.** One hero per page: the rank, the map cover, who's on top. Everything else steps down
   in size or colour, not into a box. A page with one answer to give gives it in its panel (§9, The panel).
6. **Ours, not a template.** Identity comes from the Dan glyphs, osu! covers and the Discord's real in-jokes, not from
   slogans, gradients or glass. "Authentically Unity" becomes "authentically PT Catch".
7. **Accessible by default.** Contrast, focus, keyboard access and target size are requirements, not polish.

### What makes a page look generated

A page reads as machine-made when it decorates instead of deciding. Each of these was on the site (most of them in
the newest feature, written fastest) and was taken out on 2026-11-10. None comes back.

| The tell | What we do instead |
|---|---|
| An emoji in front of a heading, button, tab or status (🏆 Top 10, 🔥 12, ✅ Submitted) | The word. A count says what it counts ("12 endorsements") (§6) |
| Pills: fully round status chips, tags and toggles | Status in words; one outlined tag; toggles with `--r-sm` (§5, §9) |
| A coloured border or tinted panel to make a box "special" (accent, gold) | `--border`. Colour on an edge is a state: selected, pressed, drop target (§5) |
| Numbers in the accent (countdowns, ranks, counts) | Figures are `--text`. The accent is for acting and "current" (§2) |
| A countdown as four boxes | One strip of figures in the stat type, split by hairlines (§9) |
| Frosted glass, blur, sections that fade up as you scroll, things that lift on hover | Solid surfaces; nothing moves unless you did something (§5, §7) |
| A landing-page home: a hero headline, a grid of big totals, "how it works" steps, a closing call to action | A front page: the community's one figure in the panel, then what to play and what's happening (§9, Home page) |
| Uppercase, letter-spaced small labels | Sentence case, `--fs-sm`, 500, dim: one label style everywhere (§3) |
| "01 02 03" step numbers, dots on a timeline | 1, 2, 3; years along one rule (§9) |
| ↗ after links, arrows as decoration | The text names where it goes (§6) |
| Chips used as links, tabs or tags | Chips filter. Links are links (§9) |
| A one-off size, radius or breakpoint "just here" | The scale, or a new token for everyone (§3–§5) |
| The same thing drawn two ways on two pages | The piece that exists (§9) |

### Two themes, one markup

The visitor picks the look: **Classic** (warm dark and rosa, the site as it has been) or **Tile** (azulejo: a cobalt
night ground, tin-white glazed panels, square corners). The footer and Settings both have the switch; the choice is
kept in this browser (`ptctb:theme`), and `index.html`'s first script puts it on the page before the first paint.
`?theme=tile` or `?theme=classic` on any address picks one and keeps it, for showing somebody.

- **Classic is `site.css` as it stands:** the token values in `:root`. **Tile is `<html data-theme="tile">`:**
  `tile.css` re-points the tokens in `:root[data-theme='tile']`, then adds the few rules a token can't say (the
  frieze, a button's thickness, the display face's width), every one under `[data-theme='tile']`.
- **The markup is the same.** A view never asks which theme is on. What draws with the theme's colours itself (the
  wall's canvas) reads them from the tokens, and draws again when the theme changes.
- **A new rule goes in `site.css` and reads tokens.** If Tile needs another value there, that is a token; if two jobs
  that share a colour in Classic part ways in Tile, each gets a role token (§2). Only a rule Tile alone needs goes
  in `tile.css`.
- **Every rule in this guide holds in both.** Tile's own three, on top: squares are things and circles are people
  (panels, covers and controls are square; avatars stay round); one glazed panel per page; one job per colour (sun
  yellow acts, rosa is you, azul is a link, cobalt on tin-white is the community's record, fruit colours name the
  three boards).
- **Changing the theme doesn't move the reader.** The two set type in different faces, so the page's height changes:
  the control that was pressed keeps its place in the window (`setTheme()` in `client/ui.ts`).
- Tile's faces (Anybody, Schibsted Grotesk) are downloaded only by a page in that theme.

---

## 2. Colour

*Sources: Color Palette (variables, flat design, base layers), Accessibility (semantic colour, contrast).*

Foundations styles everything through named variables that read role, then part, then state
(`--unity-colors-button-text-hover`). We keep short names but use the same order (`--accent-hover`, `--accent-bg`).
**No hex or rgb values outside the two token blocks:** `:root` in `site.css` (Classic) and
`:root[data-theme='tile']` in `tile.css`. If a colour has a job, it gets a token. The values in the tables below are
Classic's; Tile's are beside their tokens in `tile.css`, each with its contrast where it carries text.

### Layers

Depth comes from layers, dark to light, not from shadows.

| Token | Job |
|---|---|
| `--bg-2` #1b1617 | Recessed: text fields, the footer |
| `--bg` #1f191b | The page |
| `--surface` #282022 | Objects: Classic's panel, a card you can open, banners, menus, game options |
| `--surface-2` #32282b | Hover on objects and rows, secondary buttons, popovers |
| `--surface-3` #3e3336 | Button hover, image placeholders, tracks |
| `--scrim` | Behind the one drawer (§9, Notices) |

### Lines

| Token | Job |
|---|---|
| `--border` #372c30 | Hairlines between sections and rows; edges of objects |
| `--border-strong` #4c3e42 | Edges of controls, menus and badges; unlit Dan glyph outlines |
| `--input-border` #806e73 | Edges of anything you type into (3.6:1 on `--bg`) |

### Text

| Token | Contrast on `--bg` | Job |
|---|---|---|
| `--text` #f4ebee | 14.8:1 | Content and values |
| `--text-dim` #c1b3b7 | 8.6:1 | Secondary: labels, subtitles, the rest of a score line |
| `--text-faint` #a09095 | 5.7:1 (4.7:1 on `--surface-2`) | Tertiary: timestamps, units, table headers, placeholders. Nothing lighter than `--surface-2` behind it |

### Colours with one job each

| Token | Its one job | Never for |
|---|---|---|
| `--accent` family (`-hover`, `-bg`, `-line`, `-ink`) | **Act or current:** links, the primary button, the active tab, selected chips, the focus ring, "you" rows (`.me`), a chart's single series | Headings, slogans, decoration, categories |
| `--gold` | **Honours:** #1, Hebrew Dan stages, badges and roles, the throne | Warnings, general highlight |
| `--silver`, `--bronze` | #2 and #3 where podiums matter | Anything else |
| `--red`, `--red-bg` | **Wrong or missed:** misses, wrong answers, errors, always next to text | "Hot" or "new", decoration |
| `--cat-c` / `--cat-u` / `--cat-r` | **Map category**, as the 7px square before the word (`.cat`) | Text colour, fills, other meanings |

### Roles a theme can re-point

In Classic several jobs share rosa. They have their own tokens, so a theme can give each its own colour without a
rule changing. Use the role, not the colour behind it.

| Token | The role | Classic | Tile |
|---|---|---|---|
| `--link` | A link | the accent | azul |
| `--you`, `--you-bg` | You: your row, your marker, the line about you in a panel | the accent | rosa |
| `--on-bg`, `--on-line`, `--on-ink` | A small control that's pressed or chosen | the accent's tint | glaze, as a tile set in the wall |
| `--accent-edge` | The main button's lower edge | the accent (no edge shows) | a darker yellow: Tile's buttons have thickness |
| `--panel`, `--panel-line` | The page's panel (§9) | `--surface`, `--border` | tin-white glaze |
| `--fig-ink`, `--figure` | The panel's figure: its ink and its face | `--text`, the text face | cobalt, the display face |
| `--wall-on`, `--wall-on-2`, `--wall-off` | The completion wall: a cleared map, its second tone, a gap | rosa on `--border-strong` | cobalt on bare clay |
| `--pod-1`, `--pod-2`, `--pod-3` | The podium's numerals | gold, silver, bronze | all cobalt |

**On glaze the marks get darker, not different.** Tile's panel is light, so inside `.glazed` the text, line, link
and mark tokens are re-pointed to values that read on it (`--ink`, `--biscuit`, `--cobalt`, `--gold-glaze`,
`--red-glaze` and their neighbours: 4.8:1 or more). A grade, a miss or a board's square means the same there as on
the ground. A mark colour that's new to a panel needs its glaze value.

**osu!'s data colours** stay as they are because players already know them, but keep them small and give them no
other job:
- mod pills (`.mod-*`);
- grade letters (`.grade-*`);
- the star spectrum (`starColor()`).

This mirrors Foundations' fixed semantic set (red for error, green for success, yellow for warning).

**Rules:**
- **Colour is never the only signal.** A miss shows ✕ and a count. A pressed chip has `aria-pressed`. Links in running
  text are underlined.
- **Contrast** is at least 4.5:1 for text and 3:1 for control edges, icons, focus rings and chart marks. Check the hex
  values, not a picked pixel.
- **Figures are `--text`.** A number is never in the accent to make it louder: size and weight do that. Gold, silver
  and bronze only on a podium's first three.
- **A border's colour** is `--border` or `--border-strong`. An accent or red edge is a state (selected, pressed, a drop
  target, invalid), never a way to rank one box above its neighbours.

---

## 3. Typography

*Sources: Typography (a deliberately small scale, alignment, indentation), UI Writing Guide (capitalisation),
Accessibility (minimum size, italics).*

Foundations limits the Editor to six sizes so it stays coherent. The web needs bigger text (Unity's body text is 12px,
ours is 15px), but the same restraint applies.

### Families

| Family | Use for |
|---|---|
| Inter (`--font`) | All text and every number (tabular figures are on for the whole `body`) |
| Josefin Sans (`--display`) | H1, H2, Dan glyphs, years, step numbers |
| Unbounded 800 | `.brand` only. The file is subset to "PT Catch"; re-make it if the name changes |
| `--mono` | Bot commands and `.kbd` |
| `--figure` | The figure that leads a panel (`.fig`): the text face in Classic, the display face in Tile |

No fourth family, and no body text or slogans in the display face. Tile has its own two, in the same roles:
Schibsted Grotesk for `--font` and Anybody (a variable width, set wide for headings and figures) for `--display`.

### Scale

There are no in-between sizes.

| Token | px | Role |
|---|---|---|
| `--fs-xs` | 12 | The floor: chart axes, tags, tab counts. Short runs only |
| `--fs-sm` | 13 | Secondary text: score lines, labels, menus |
| `--fs-md` | 15 | Body, table cells, buttons |
| `--fs-lg` | 17 | Lead paragraphs, the pp in a score row, `kv` values |
| `--fs-xl` | 20 | Small section headings |
| `--fs-2xl` | 26 | The big number (stat tiles, hero stats) |
| `--fs-3xl` / `--fs-4xl` | 36 / 48 | Duel values; the hero H1 or a result, once per page |

**Rules:**
- **Levels** differ in at most two of size, weight and colour.
- **Weights:** 400 for body, 500 for labels, 600 for emphasis and buttons, 700 for numbers and headings, 800 only for
  big result numbers. Don't bold a label just to group things (*Content Organization*).
- **Alignment:** left everywhere. Button labels, empty states and the duel or scoreboard figures are centred. Number
  columns (`td.num`) are right-aligned.
- **Case:** sentence case for every heading, label, button, tab, menu item and table header. No uppercase and no
  letter-spaced labels, anywhere. Acronyms stay as they are (PT, SS, HDDT, pp, FC). Foundations' writing guide prefers
  title case for Editor labels, but its Button page asks for sentence case. The user chose sentence case.
- **One label style:** the small text that names a figure, a field or a column (`.stat-label`, `.kv dt`, `.field
  label`, `th`, a countdown's units) is `--fs-sm`, 500, `--text-dim`. Don't invent another.
- **Headings:** H1 is the page (fluid, up to 40px; 48px on home only). H2 is always `--fs-xl` in the display face; a
  title inside a card or column is `.card-h` (`--fs-md`, 600, Inter). No in-between heading sizes for one component.
- **Italics:** only the one-line event quip and the quote in it. What people wrote (captions, notes) is set upright.
- **Truncation:** end-truncate titles with an ellipsis, and keep the full string in the accessible name or `title`.
- **Line length:** under about 75ch for running text.

---

## 4. Spacing and layout

*Sources: Content Organization (group with spacing: 2px within a group and 8px between groups; containers last),
Windowing (adapt to size, avoid two scrollbars).*

### Spacing scale

They are tokens in `:root`, and every padding, margin and gap uses them.

| Token | px | Typical use |
|---|---|---|
| `--sp-1` | 4 | Icon to text; chip to chip |
| `--sp-2` | 8 | Items in a group (buttons in `.btn-row`) |
| `--sp-3` | 12 | Padding inside small controls and rows |
| `--sp-4` | 16 | Page gutter; padding inside objects; `.grid` gaps |
| `--sp-6` | 24 | Between groups in a section |
| `--sp-8` | 32 | Under the page head |
| `--sp-12` | 48 | Between sections |

**Rules:**
- The space between groups is at least twice the space within one, as with Foundations' 2px versus 8px.
- Neighbouring objects share the same inset.
- No inline `style=""` in page JS; add a class.
- **Px only where it isn't spacing:** 1–3px optical nudges (a baseline, a pill's border), offsets that cancel another
  value (a bleed of `-16px` under a 16px inset), and sizes that come from geometry (the 72px row indent under a map
  cover, the jersey's 170px, the hamburger's line spacing). Everything else is a step.
- **Which step:** icon or dot to its text `--sp-1`; items in a group `--sp-2`; padding inside rows and small controls
  `--sp-3`; the inset of objects (tables, row lists, menus, toasts, cards) `--sp-4`; between groups `--sp-6`; under
  a head or between blocks `--sp-8`.

### Grid

- **Column:** `--page` is 1180px, centred, with 16px gutters. Only the azulejo tiles sit outside it, kept 140px clear
  of the text.
- **Grids:** reuse `.grid-2/3/4` (2 columns under 900px, 1 under 620px) and `.grid-auto` before writing a new one.
- **Breakpoints:** 480 (small phone), 600 (tables fold, `.col-opt` hides), 760 (layouts stack) and 940 (the nav
  becomes a menu). Don't add others. Written the other way, a breakpoint is `min-width` one pixel above it (761px).
  The top bar has three of its own, where its contents stop fitting (420, 1060, 1180); nothing else uses them.
- **No sideways page scroll on phones.** Only `.table-wrap` and the `.diffs` strip may scroll sideways, and never both
  ways at once.
- **No box inside a box.**

---

## 5. Shape, borders and elevation

*Sources: Color Palette (flat design, accented borders, base layers), Interactions (rounded corners and containers
signal interactivity).*

### Radii

Never above 5px, and no pills: nothing is fully rounded but a person's avatar. Tile sets all three radii to 0:
squares are things, circles are people.

| Radius | Use for |
|---|---|
| `--r` 5px | Objects and controls: `.btn`, `.input`, `.glazed`, `.mapcard`, `.banner`, menus |
| `--r-sm` 3px | Small controls: `.chip`, `.fun-chip`, small toggles (thank, endorse), `.diff`, `.map-cover`, `.kbd` |
| `--r-xs` 2px | Marks inside text: `.mod`, `.pos`, `.stars`, tags (`.legend-tag`), meters |
| 50% | People (avatars) only. Maps are rectangles |
| 0 | Open sections: `.card:not(.card-link)`, `.stat`, `.notice`, `.empty` |

### Containers

- **A full box** (fill, 1px border, radius) is for one object you open or act on whole: the page's panel, a map
  card, a banner, a game option, a Dan stage or a menu.
- **Lists are ruled, not boxed.** A table, a row list, the activity feed and the command list are rows on the page's
  ground, split by `--border` hairlines, with a `--border-strong` rule under a table's header and under a feed's day.
- **Everything else is open:** a `--border` hairline above it or between its items.
- **No coloured `border-left` callouts**, and no tinted or accent-bordered panels for notes, warnings or "done"
  messages: a note that must stand out sits between two hairlines (§9, Notices). The 2px inset accent edge on `.me`
  rows stays, because it marks a state.
- **No dashed borders**, an empty slot's included: an empty place is an unfilled outline.
- **Inputs are inset:** a `--bg-2` fill and an `--input-border` edge. **Actions are outset:** a `--surface-2` fill and
  a `--border-strong` edge. These are Foundations' inset and outset borders.

### Elevation

- **On the page:** no shadows.
- **Floating layers** (popovers, toasts, the toggletip bubble) may have one neutral black shadow: `--shadow-float`.
- **No glows:** no coloured shadows, `text-shadow` halos or gradient surfaces.
- **Nothing is translucent or blurred.** The top bar, its menus and any sticky bar are solid (`--bg`, `--surface`).
  The one see-through thing is `--scrim`, behind the drawer.

---

## 6. Iconography

*Sources: Iconography (simple glyphs on a 16px grid, one neutral colour unless the colour means something), Label and
Tooltip (every icon has a name; avoid icons in buttons).*

### The Dan ladder is the mark

- **Lit numerals** are `--text`. **Lit Hebrew stages** are `--gold`.
- **Unlit stages** are a 1px `--border-strong` outline. Hebrew stages use a solid 30–35% gold instead, because their
  system font's contours show through an outline.
- **The highest stage reached** gets a 2px accent rule under it.
- **Where it appears:** `.rung` on home, `.dan-stage`, the profile `.jersey`, the `.climb` loader and `.lost-glyph`.
- Use the glyphs for Dan things only.

### Other icons

- **The logo** (`logo.svg`, 32px beside the wordmark) is never recoloured.
- **Functional icons** are inline SVG, 16px, `currentColor`, 1.5–2px stroke (the search icon is the model). Only use
  them for universal meanings: search, compare (⇄), close, disclosure.
- **Characters** (★, ✕, ✓) are text beside a number or word.
- **Icon-only controls** need an `aria-label` and a visible name. On phones prefer a word, as the "Search" toggle does.
- **No icons inside text buttons** unless the action needs one.
- **No emoji in the interface:** not before a heading, button, tab or link, not as a status, not as a counter's
  unit, not in a toast. Say it in words ("12 endorsements", "Submitted", "Thanked."). They belong in opt-in easter
  eggs and in text copied to Discord. The one exception is 🍌, the unit of Bananas (the user's choice): it follows an
  amount the way ★ follows stars ("240 🍌", `bananas()` in `core/bananas.js`), and never stands alone as an icon or
  decoration.
- **No arrows after link text**, the "opens elsewhere" ↗ included: the text names where it goes ("Open on osu!",
  "Vote on Discord"). An arrow only points a direction on a control that steps (← Previous, Next →, ↑ Higher) or
  between an old and a new value (1,500 → 1,662).

---

## 7. Motion

*Sources: Accessibility (no flashing, the right loader), Tooltip (0.4s delay), Selection History (the updated
highlight is enough feedback; no intrusive animation).*

Foundations has no motion page, but its guidance is consistent: motion confirms a change and never performs.

| Kind | Duration | Examples |
|---|---|---|
| State change (colour, border, fill) | 120ms, `ease` | Buttons, chips, `.card-link`, inputs |
| Small movement (4px or less); a menu opening | 120–200ms | `.nav-menu`, `.peek-pop` |
| Hover intent before a menu opens | 80–100ms delay | `.nav-cat`, `.peek` |
| Transient message | 6s (the `toast()` default), then fade | Toasts |

**Rules:**
- Animate only `opacity`, `transform` and colour; never layout.
- **One change per hover:** colour or fill. Never a lift, a scale or a shadow.
- **Nothing animates on arrival or on scroll.** A page is there when it's drawn; sections don't fade or slide in.
- **Only loading loops** (`.climb`). No pulses, shimmers or breathing glows. Easter eggs are opt-in and play once.
- **Reduced motion:** every animation has a `prefers-reduced-motion: reduce` rule next to it, and that rule has its
  twin right after it under `html[data-motion='reduce']`: Reduce picked on `/settings`, whatever the device says
  (`design-check.mjs` checks). JS uses `reducedMotion()` and `scrollBehavior()`, which follow both.
- **Nothing shifts the page:** reserve space while loading (`placeholderRows()`, `main#content { min-height }`).

---

## 8. States

*Sources: Interactions (states; hiding versus disabling; invalid entry), Empty States, Errors and Messaging, Progress
Bar.*

| State | Look | Rule |
|---|---|---|
| **Hover** | Actions: the fill moves up one layer. Inputs: the border lightens. Links: underline. Title links: accent | This follows Foundations (lighter fill for actions, lighter border for inputs). Never the only cue |
| **Focus** | `:focus-visible`: a 2px accent outline at a 2px offset. Inputs: an accent border | Distinct from hover, never clipped by a parent. No ring on the H1 that the router focuses |
| **Pressed or checked** (a toggle that stays on: `.chip.active`, `.btn[aria-pressed]`, `.fun-chip`; a choice's radio drawn as a button, `.choice`; a switch, `.btn[role=switch]`) | `--accent-bg` fill, `--accent-line` edge, accent text; toggles and choices add ✓ (out of the accessible name: `content: '✓' / ''`), a switch says On or Off in words | `aria-pressed` on a toggle, `checked` on a radio, `aria-checked` on a switch |
| **Current or selected** (`.tabs a.active`, `.nav-top.active`, `.diff[aria-current]`, `.dan-stage.selected`) | Tabs and nav: a 2px accent underline (a bottom border; an inset shadow leaves a sliver beside a tab of fractional width). Objects: an accent border on `--accent-bg` | Always with `aria-current` |
| **You** (`.me` rows) | `--accent-bg` and a 2px inset accent left edge | Only the player signed in with osu! in this browser |
| **Disabled** | `opacity: .45`, no hover change | Hide a control that rarely applies. Disable one that's usually there, and say why in visible text. Never hide buttons. One waiting on what it started (the snipe shield, until the bot answers) is `aria-disabled`, not `disabled`, so the focus stays on it |
| **Invalid input** | Number fields keep the last valid value | No red borders while typing |

### Empty

Centred, between hairlines (`.empty`), with one or two sentences, at most one button and no error styling. An empty
list isn't a failure. There are three kinds:
- **Blank** (nothing matched): `emptyFiltered()` with "Clear filters".
- **Idle** (nothing chosen yet): "Pick a player to compare".
- **Day zero** (never used): one line of invitation and one action.

### Loading

- Use the indeterminate `.climb` loader and placeholder rows at their real height.
- Never show something that looks like a progress bar for an unknown wait.
- The text is "Loading…", never a joke (§12).
- Announce the result with `announce()`.

### Error

- Write the **problem, then the cause, then the fix:** "This player isn't tracked yet. The bot adds players when they
  join the Discord. Check the link or search for them."
- Never start with "Error", and never lead with a raw message or HTTP code.
- Use `--red` only next to text.
- Choose the form by scope:
  - The whole page failed: an error page.
  - One section failed: an inline line in its place (as in the profile's "Couldn't load all plays").
  - Brief feedback: a toast.

---

## 9. Components

*Sources: the matching Foundations component pages (Button, Toggle, Radio Button, Tab, Dropdown, Slider, List and
Multi-column Views, Label, Help Box, Tooltip, Search Field, Text Field, Foldout).*

### Use the piece that exists

A new feature is built from these. If what you need is in the left column, the right column is how the site already
draws it; a new class may add layout, never a second look for the same thing.

| You need | Use |
|---|---|
| A status ("Draft", "Voting is open", "Voided") | Words: `.badge` (`.t10-state`), dim; `--text` when it's good news, `--red` for a problem |
| A small mark or value beside a name ("legend", "clip", "3 of 5") | The tag: `.legend-tag` (`.t10-pill`), a thin outline, `--r-xs` |
| A toggle that stays on (a filter, thank, endorse) | `.chip` / `.btn[aria-pressed]`: `--r-sm`, the pressed look of §8 |
| One of a few settings, which takes effect at once (Settings' choices) | A radio group drawn as the toggle buttons: a fieldset, `.choices`, a `.choice` per native radio (Settings, below) |
| A setting that's on or off (the snipe shield) | A switch: `.btn[role=switch][aria-checked]`, its name, then On or Off in `.switch-state` |
| A switch between sibling views | `tabs()`; a second, smaller switch inside a tab is a `chipGroup()` under the page head |
| Links to other pages or to parts of this one | `.page-links`, `.jump-links`: plain accent links in a row |
| A figure with its name (a stat, a countdown, a total) | `stat()` or `.kv`: the label above, the value in `--text` |
| A list of things | `.rows` / `scoreRow()`, or a table |
| A note | `.notice`: plain dim text. One that must not be missed: text between hairlines |
| Nothing to show | `.empty` |
| A thing with its own state and action (a ballot, a game, a Dan stage) | A box: `--surface`, `--border`, `--r` |

### Buttons (`.btn`)

- **Sizes:** 36px, `.btn-small` 30px, `.btn-icon` 30px square.
- **`.btn-primary`:** at most one per view.
- **`.btn-discord`:** only for the invite, and never beside a primary button.
- **`.link-button`:** an action that looks like a link.
- **Labels:** one line, one to three words, starting with a verb ("Join the Discord", "Clear filters"), with no end
  punctuation. Add "…" only when more input follows.
- **Order:** primary first, then secondary; destructive actions sit apart.
- **Toggles** that stay on use `aria-pressed`. A setting that's on or off, like the snipe shield, is a switch
  (`role="switch"`, `aria-checked`) that says On or Off in words; its name stays the same either way.

### Links

- Accent and not underlined in navigation and lists. Underlined in running text.
- The text names the destination, and the same destination always gets the same text.
- Never "click here".

### Chips (`.chip`, `chipGroup()`)

- Filters: a labelled group of toggle buttons for five or fewer options that should all be visible. Use a `.select`
  for more.
- A chip that only shows a value is a `.badge`. A chip that only goes somewhere is a link: "On this page" links are
  `.jump-links`, not chips.
- A chip row that switches what the page shows sits under the page head, never above the H1.

### Tabs (`tabs()`)

- Tabs switch between sibling views of one thing. They are real links with `aria-current` and an optional `.count`.
- The `.count` is a number, or a short live figure where the views are challenges: Challenges shows "5d left", "29d
  left" (King of the hill's month), "10th Dan", "30" (#1s up for grabs), "5" (open bounties) and "79.3%", so each tab
  says where it stands before you open it.
- One or two words, at most about six tabs, and no heading repeating the tab name.
- Tabs are spaced by a gap, not padding, so a strip that wraps on a phone starts every line at the left edge.
- If the views need comparing side by side, use columns instead.

### Menus (`.nav-menu`, `.you-menu`, `.peek-pop`, `.search-pop`)

- **Position:** attached to the thing that opened it, never covering it.
- **Opening:** on click or tap (desktop nav: after a short hover pause).
- **Closing:** on Escape, a click outside, losing focus, or a choice.
- **Structure:** one level, no sub-menus. Hover is `--surface-2`; the current item is the accent.

### Star-range slider (`.range`)

- Two thumbs and one track, with a **single Rosa fill** for the chosen range.
- The value reads out as text (`.range-out`), with a reset link once the range is changed.
- **Thumbs** are 18px, `--text`, with an extra accent ring on focus.
- **Hit area:** the whole strip, 44px tall on phones. Arrow keys step the focused thumb.
- A slider sets one linear quantity. Where precision matters, pair it with a number field.

### Tables and score rows

- **Tables** (`.table-wrap`):
  - Headers are labels (§3: `--fs-sm`, dim, sentence case) over a `--border-strong` rule; numbers right-aligned.
  - No box around it: its rows are ruled on the page's ground (§5).
  - Rows get a `--surface-2` hover.
  - Under 600px, `.col-opt` columns fold into `.cell-sub`.
- **Score rows** (`scoreRow()`):
  - **One number leads:** pp, `--fs-lg`, 700, on the right.
  - The rest is one dim run: grade, accuracy, combo, misses or FC.
  - Mods only when not nomod. The category square only on mixed lists.
  - Position as faint text, gold only for #1. The time is last and faint.
  - No pills except where osu! uses them (mods, stars).
- **Marks:** `.me` for your rows, `.target` for a linked row.

### Stat tiles (`stat()`)

- **Rank first:** the value is the PT rank with a small `.stat-unit` "PT", and the subtitle carries the pp and global
  rank.
- **Layout:** one open strip split by hairlines, not boxes, with rows aligned via subgrid.
- **Label:** a sentence-case noun phrase in `--fs-sm`, dim.
- **Value:** `--fs-2xl`, `--text`. It shrinks to fit (`.stat-fit`) and never wraps.
- **A countdown** is this strip too (`.t10-cd`): days, hours, min and sec as four figures under their labels, split
  by hairlines. Not four boxes, and not in the accent.
- A value that links to its leaderboard uses `.stat-link`.
- At most one strip of four to six tiles per page, with the hero first.

### The panel (`.glazed`)

The page's one loud thing (§1), on the pages that have one answer to give. It is the only large filled surface on a
page: a card in Classic, a tin-white glazed tile under a cobalt frieze in Tile.

| Page | Its panel says | Drawn by |
|---|---|---|
| Home | The share of ranked osu!catch cleared in Portugal, your part beside it, and the wall | `hero()`, `views/home.ts` |
| Leaderboards (Converts, Loved, Ranked) | The board's first three (`.podium`) | `podium()`, `views/rankings.ts` |
| A map | Who holds the #1, with the play that holds it, and where you stand against it (`.verdict`) | `verdict()`, `views/map.ts` |
| A profile | The player's best place in Portugal and its board, with their highest Dan (`.pro-plaque`) | `plaque()`, `views/player.ts` |
| Completion | The share cleared, the count, and the wall | `views/completion.ts` |

- **Markup:** `.glazed` holds `.frieze` (Tile's band of tile: hidden in Classic, `aria-hidden` always) and
  `.glazed-in`. The figure that leads is `.fig`; a small label over a block is `.panel-label`.
- **One per page, and not on every page.** A list page (Players, Maps, Activity, Records, Commands) has none: its page
  head and its list are enough. A second thing that wants a panel is a section.
- **It answers the visitor first.** Signed in, it says where you stand: your place and the gap to the player ahead,
  your part of the goal, "You hold the #1 here." Signed out, it says what the community's record is. The line about
  you (`.standing`, `.you-line`) is on `--you-bg` with the edge that marks "you" everywhere, and it isn't drawn for
  anyone else.
- **A gap is said in what the list is sorted by** (pp, or classic score on a ranked map's board), and two plays with
  nothing between them are "level", never "0 behind".
- **It repeats nothing it replaces, and hides nothing.** The podium's three are still rows of the table under it, so
  a filter finds them; the map's #1 is still row one of its board.
- **Nothing decorates it:** no icon, no slogan. One action at most (Home's "Pick a map to clear").
- Inside it Tile's colours are re-pointed for glaze (§2, Roles a theme can re-point); the rules don't change.

### Community goals and progress

A goal the whole community works toward (the Dan course, the completion goal) is shown as **one band**: a mark of how
far Portugal has got, then a one-line caption.
- **The mark** is the ladder's glyphs (`ladderBand()`) or a figure on a thin meter (`.goal-line`: the share in
  `--fs-2xl`, then a 4px `.goal-bar`, accent for the done part only). The mark is one link to the goal's page.
- **The caption** (`.hero-caption`) starts with a bold lead-in naming the goal, gives the count in plain words, and ends
  with one link ("See what's left", "Open the Dan course").
- **Meters only for known totals** (§10), never a percentage without its "x of y" in text beside it.
- **Completion's own page and Home** have the big result, as their panel's figure. Anywhere else the figure stays
  at stat-tile size, so it never competes with that page's hero.
- **The wall** (`wall()` in `client/wall.ts`) is the completion goal drawn whole: every ranked map as a small tile, in
  the order they were ranked and banded by year, a cleared map in `--wall-on` and a gap in `--wall-off`. A gap names
  its map when pointed at and opens it on a click; on Completion a year on its axis is a button that filters the
  list under it. It's a canvas, so it says the same in words (`role="img"`: the count, then each year's share), the
  key under it names both colours, and the page works without it: until it's drawn, and without scripts, the
  goal's meter stands in its place.
- **A nudge** ("what to play next for it") is an open list of at most three map lines under a sentence-case heading,
  with a link to the full list. No box, no button.

### Home page

The home page is the community's front page, not a landing page. It goes straight to the data: how far we've got
and your part in it, what to play next, what's happening, who's on top.
1. **The panel** (`hero()`): the share of ranked osu!catch cleared in Portugal as the H1's figure, with the count left
   in its line. Beside it, signed in, your part (your place on the ranked board, the ranked maps on your board, the
   #1s you hold) and the page's one button, "Pick a map to clear"; signed out, what the site is in one sentence that
   carries the totals in words, with the Discord as the one button and "How to join" and "Find yourself" as plain
   links. Under both, the wall and its key, with the latest first clear.
2. **Still to clear** (`goalNext()`): the three easiest ranked maps nobody has passed, each a card that opens the map.
   What to do about the figure, straight under it.
3. **Two columns:** what to play on the left (map of the week, "This week so far", King of the hill's month); what's
   happening on the right (recent activity as a ruled list, then the open bounties), from meta.json's `hill` and
   bounties.json, never hill.json.
4. **Portugal's best:** the three top 5s. Each board's name is the link to its leaderboard.
5. **The Dan course:** the ladder, full width (`.hero-ladder`), then the throne line (Tris's #1s, a ruled row).
6. **Since 2018** (the years along one rule, no dots), and nothing after it.

What it must not grow back, because each is what a generated landing page has:
- **A headline hero:** a slogan beside a grid of big totals. The panel's figure is the one number the community is
  working on, and it changes when somebody passes a map; totals nobody came to look up go in the sentence, and
  Records has them as figures.
- **"How it works" steps** or any section that sells the site. How to join is its own page, one link away.
- **A second button**, a slogan, or a closing call to action. The footer's Discord button is enough.
- **The same link twice in one section** ("All leaderboards" and three "Full leaderboard"s).

Completion appears twice and never more: the panel, and "Still to clear" under it. The first paint needs neither
`completion.json` (about 90 KB compressed): both read the home data's `completion` (`homeGoal()` in
`tools/lib/completion.mjs`), and the panel shows the goal's meter. The entry then fetches `completion.json` and draws
the wall where the meter was, in space kept for it. Each part hides on its own when the data doesn't have it yet;
data from before the goal gets the plain page head (`.home-head`) instead of the panel.

### Cards and objects

- **`.card`** is an open section: a hairline above it and a small sentence-case title (`h2.card-h`).
- **`.card-link`** is one clickable object; on hover its fill and border step up one layer.
- **`.banner`** has real cover art and is the hero of map and challenge pages.

### Badges and tags

Prefer status as words in the line under a name (`.profile-line`): Foundations doesn't box static status.
- **`.badge`** is a status outline: gold for honours, accent for "you", red for problems.
- **Challenge chips** (`challengeChips()`, `core/challenge-chips.js`): a map that's in a running challenge gets a gold
  badge linking to its tab ("Map of the week", "King of the hill: HR · Open", "Wanted: FC"). The map page shows them all;
  a Challenges tab shows only the others, so a map in two challenges links both ways.
- **`.legend-tag`** is the "legend" or "inactive" tag: faint text in a thin `--border-strong` outline (the user's
  choice; the one boxed status), middle-aligned so it's centred on the name. It must explain itself visibly (see
  Tooltips). It is the site's only tag: "Experimental" (`.exp-tag`) and the Top 10's marks (`.t10-pill`: "clip",
  "you", "3 of 5") are the same outline, never a filled or round pill.
- **`.fun-chip`** is an in-joke as a toggletip, on profiles and maps only, three at most before "+N more".

### Search and fields

- **The search field** (`.search-field`) is at least 150px wide (220px in the bar), with the magnifier on the left and
  a `/` hint.
- Results update as you type: at most 8, the match in the accent, and a "See all" row.
- **On phones** a "Search" button opens a full-width row.
- **`.input` and `.select`** are 36px tall, with an `--input-border` edge that turns accent on focus. The label sits
  above in `--fs-sm`, with no colon. They're at most about 320px wide in a toolbar.
- Placeholders are hints, never labels.

### Tooltips and toggletips

- **`title=""`** may only repeat what is already visible, such as the full date behind "3 days ago" or a truncated
  title. It doesn't show on touch or keyboard.
- **Explanations people need** go in visible text, the glossary, or a toggletip:
  - a row of in-jokes under a name: `funChips()`, with the tip in the line under the row;
  - one tag or word in a line or a table cell ("legend", "inactive", "estimated"): `tipTag()`, a button that opens one
    shared bubble (`.tip-pop`) beside it. The bubble is fixed to the window, so a scrolling table can't clip it, and is
    a live region, so it's read out. Escape, another click, losing focus or scrolling closes it.
  - Inside a link a button can't go, so `tipTag(…, { plain: true })` gives the bare tag; the page it links to explains.
- **Length:** under 200 characters. Complete sentences end with a full stop.

### Bananas (wallet, pot, post form)
- **A wallet** is an open `.card` on the profile: a `.kv` strip (wallet, earned, in open bounties), one line about the
  1,000-earned gate, then the latest lines as a quiet `.ledger` (label, signed amount, relative time). No "richest"
  board anywhere: Records shows what's earned and given.
- **The pouch** (never signed in) leads with "Sign in to collect your 240 🍌" for its owner, gold amount, one button.
- **A bought name colour** (`--name-*`, `nameClass()` in `core/ui.js`) is the one other job a colour may have: it only
  ever colours that player's name, wherever names are listed, and nothing else. All six pass 5.6:1 on every layer.
  It needs no other cue, as it says nothing. Gold and rosa are lighter than `--gold` and `--accent` so a name never reads
  as an honour or as "you"; an inactive player's row still greys it.
- **A pot** is a line under a bounty's dare (`.bounty-pot`): the amount in gold, poster, funders, end date.
- **Anything that spends** shows the cost, your wallet before and after, and each rule the bot will check as a ✓/✕
  list (`.checks-list`) before the button, which stays disabled, with the reason in visible text, until they're met.
  It opens in place (`aria-expanded`), never in a modal. The answer comes back as a toast and in "Your requests".

### Admin panel (`/admin`)
- Only for admins: anyone else gets "Admins only" and no data, and only admins see it in the You menu.
- **A setting** is a row: its description as the label (in the visitor's language), then the key in `--mono`, the
  default and when it takes effect in `--text-faint`, and its typed field on the right (under the text on a phone):
  a number with min/max/step, a checkbox for on/off, one box per value for a fixed-length list. "Changed from the
  default" is in words with a Reset link; a row edited and not sent yet gets the accent edge, an invalid one a red line
  under it saying the range.
- **Order: what waits on an admin first.** A drafted King of the hill pool is the first card, with the accent edge
  and Approve as the page's one primary button; once live, its tools fold away. Then the open bounties, each with its own
  Cancel, then players and maps, then the settings, then the log. Your requests the bot hasn't answered sit at the top
  of their card.
- **Settings fold by group** (`details`, closed to start): the summary row says how many settings, how many are changed
  from the default, waiting for the bot, or edited and not sent. "Find a setting" matches word starts in the
  description and key and opens the groups with a match; a checkbox narrows to the changed ones.
- **Each group saves on its own**, in two steps like the shop: "Review changes…" lists old → new, then Send. The
  other actions are the same two steps. Esc steps back.
- **The log** puts your requests the bot hasn't answered first ("waiting for the bot, up to 15 minutes"), refusals as
  the code in words, and shows 15 lines until "Show all".

### Settings (`/settings`)
- **Two groups**, each under its H2: "In this browser" (Map links first, as most visitors come from the bot's
  `!maplinks`, then the language, the theme, song previews, motion and usage counting), and "osu! account" (the sign-in, and the
  snipe shield, which the bot keeps). The group's name is the scope note; there's no intro under the H1.
- **A setting** is its h3, its control and at most one short note. It takes effect at once, with no Save, and says so:
  "Saved." beside the h3 for 3 seconds (it fades out, except under reduced motion), and once through `announce()`
  when a run of changes stops.
- **A choice** is a radio group drawn as the toggle buttons: a fieldset whose legend holds the h3, a `.choice` per
  native radio, the checked one pressed with its ✓ (§8). It reads "2 of 3" and takes one Tab stop, and the arrow keys
  pick. Not in Language: a language that changes the one shown reloads the page, so there the arrows only move, and
  Space, Enter or a click picks; back from the reload, the focus is on it. A choice that follows something else says
  what that is now: "Same as my browser (English)", "Follow my device (reduced)".
- **The theme** changes under the reader at once, so the page is its own preview, and the choice that was pressed
  keeps its place in the window (§1, Two themes). The footer has the same switch on every page.
- **A number** is the star filter's slider with one thumb (`.range-one`), read out beside it ("Off" at 0). The song
  previews' volume has Listen beside it, the map of the week's clip, which follows the thumb as it moves.
- **Map links switch in place**: a POST to `/maplinks/<choice>` sets the cookie and answers 204. The page never writes
  `document.cookie` (Safari keeps a script's cookie 7 days). Should the POST fail, the page goes to
  `/maplinks/<choice>` instead, which comes back to `/settings#map-links` as the bot's `!maplinks` link does, and
  there the choice shows as saved.
- The page reuses each feature's own control: the privacy page's counting switch (after a click, the focus moves to its
  new state), the profile's snipe shield, the You menu's sign-out (after which the focus goes to the sign-in).

### Notices, toasts and disclosures

- **`.notice`** is a plain dim paragraph. A note people must not miss (the mods' warning where you write, "your
  ballot is in") is text between two hairlines (`.t10-modwarn`, `.t10-done`, `.t10-cta`), never a tinted or
  accent-bordered panel.
- **`.toast`** is only for brief confirmation ("Copied"), never for something that needs action. A sentence, with no
  emoji.
- **No modal dialogs.** Foundations keeps those for questions the user must answer, and the site has none. The one
  layer over the page is the Top 10's dossier drawer (a player looked up without losing your list): it slides over
  `--scrim`, closes on Escape or a click outside, and nothing else may use the pattern.
- **Steps** (`.steps`) are numbered 1, 2, 3 in the display face, never "01". **A timeline** (`.since`, `.timeline`) is
  its years along one rule, with no dots or markers.
- **`details.history`** holds heavy, secondary content. Its summary is in sentence case with "Show ▸" and "Hide ▾".
  Never hide frequently used controls in one.

---

## 10. Data visualisation

*Sources: Accessibility (colour never alone, colour blindness, alt text), Progress Bar (bars only for known
quantities).*

`core/charts.js` draws the charts; they are styled by `.chart`, `.legend`, `.chart-tip` and `.hbars`.

- **One series** is the accent. Grid lines are `--border`, axis text `--text-faint` at 12px, tracks `--surface-3`.
- **Two sides** (Compare): the accent for the first player and one other colour for the second, always labelled with
  names.
- **Categories** use the `--cat-*` colours, always with a word in the legend.
- **Dashed means estimated** (`.line-dashed`), and the legend says so. Dashes mean nothing else anywhere.
- **Every chart** has an accessible name listing its values, is keyboard-focusable with arrow-key readout
  (`chartHover`), and shows exact numbers in `.chart-tip`.
- **Bars start at zero.** No 3D, no gradient fills, no pies; use `.hbars` for shares.
- **Meters** only for known quantities, such as stages passed out of 19.
- **Star pills** use osu!'s spectrum because it's osu!'s data colour. Controls such as the slider stay single Rosa.

---

## 11. Accessibility

*Sources: Accessibility (contrast, focus, click targets, keyboarding, alt text, link text, checklist).*

| Area | Target |
|---|---|
| Text contrast | 4.5:1 or more, `--text-faint` included, on whatever it sits on |
| Non-text contrast | 3:1 or more for input edges, focus rings, slider tracks and thumbs, chart marks, category squares |
| Focus | Visible on everything interactive, distinct from hover, never clipped |
| Touch targets | **44 × 44px** for primary touch controls (Foundations cites WCAG 2.5.5). **24 × 24px** minimum for everything else (WCAG 2.5.8): extend the hit area with padding where the visible element is smaller |
| Keyboard | Tab, Shift+Tab, Enter, Space, Escape and the arrow keys work everywhere, in visual order, with no traps. `/` opens search |
| Structure | One H1 per page, focused on navigation; headings in order; labelled landmarks; table captions and `th scope` (`enhanceTables()`) |
| Live updates | New result counts and lists go through `announce()` |
| Images | Covers and avatars beside a name are decorative (`alt=""`). Other alt text says what the image is, without "Image of" |
| Motion | `prefers-reduced-motion` everywhere; nothing flashes |

**Before committing UI:**
- Check at 375px and at 1440px, in both languages (Portuguese runs longer).
- Use the page with the keyboard only.
- Turn on reduced motion.
- Check each new colour pair's contrast from its hex values.

---

## 12. Voice and content

*Sources: UI Writing Guide (clear, concise, consistent, action-oriented, user-centric, inclusive), Errors and
Messaging, Label, Tooltip, Accessibility (link text).*

**Voice:** a regular from the Discord explaining the site to a friend. Plain, short, specific and slightly dry. Say
"you".

**Microcopy:**
- **Headings** say what the page is ("Leaderboards"), never a slogan. `pageHead()` takes at most one plain sentence of
  intro.
- **Labels** are nouns of one to three words, with no end punctuation. **Buttons and menu items** are verbs.
- **Explain once**, where it's needed, and link to `/glossary` instead of repeating the explanation above every table.
- **Words, not symbols:** a status, a confirmation and a count are written out ("Submitted · public", "Thanked.",
  "3 endorsements"). No emoji stands in for a word (§6).
- **Use players' own terms:** pp, FC, SS, nomod, HDDT, converts, loved, snipe, Dan. New terms go in the glossary.

**Languages:**
- Every string the site shows goes through `t()`, `th()` (with markup) or `tn()` (plurals) from `core/i18n.js`, written
  in English, and gets its Portuguese in `core/pt.js`. `node tools/i18n-check.mjs` lists what's missing.
- Write whole sentences with `{placeholders}`, never English pieces glued together: Portuguese word order differs.
- The Portuguese is European ("ecrã", "utilizador", "equipa", "a jogar"), says "tu", and keeps players' own terms
  (above) as they say them. The terms used for each thing are at the top of `core/pt.js`.
- Never translated: player names, map titles, Discord role and Dan stage names, route slugs, `data-track` values.
- Switching language reloads the page, so a module may translate its text once, when it loads.

**Numbers:**
- Always format through `core/fmt.js` (en-GB, or pt-PT on the Portuguese site: 12 345, 812,34): `num` (12,345), `pp` (1,062 / 812.34), `acc` (99.74%), `rank`
  (#1,563), `plural`.
- A missing value is "—".
- Units: `1,062pp` in rows (`ppText()`) and "8,366 pp" in running text; `1,419x`; `3 ✕`.
- Ranks carry `#` and a scope: "#1 PT", "#288 global".

**Dates:**
- Use `fmt.date` (7 Oct 2025, or 7 out. 2025), `fmt.ago` (3 days ago) and `fmt.monthYear` (Mar 2019).
- Use relative time for recent activity, with the full date in `title`. Use absolute dates for records and history.
- Weeks are in Europe/Lisbon time.

**In-jokes:**
1. **Only real ones**, from the Discord and its people: badge names, Dan role lore, Tris's throne, Alphonse, "Ainda
   há muita sopa para comer". No invented or generic gamer quips.
2. **At most one per view**, where regulars will find it: the footer quip, the 404, a badge tip, a Records caption.
   Never in loaders, empty states, errors, labels, buttons or headings.
3. **A joke sits beside the information, never instead of it.**
4. **Easter eggs stay opt-in** and respect reduced motion.
5. **On the English site, Portuguese only as quoted lore** (`lang="pt-PT"`), which stays as it is on both.

**Errors:** problem, cause, fix (§8). Polite and blameless. Never "invalid", "illegal" or a bare "Something went
wrong".

---

## 13. Review checklist

**Do:**
- [ ] Run `node tools/design-check.mjs` (and `npm test`, which runs it).
- [ ] Use existing tokens and helpers. A new colour, size or space becomes a token in `:root`, with its Tile value
      in `tile.css` when Tile's differs.
- [ ] Write the rule in `site.css`, reading tokens. Only what Tile alone needs goes in `tile.css`, under
      `[data-theme='tile']`.
- [ ] Build from the pieces in §9's "Use the piece that exists" before writing a class.
- [ ] Give each view one hero; everything else steps down in size or colour.
- [ ] Box only objects you can pick up whole; group with space and hairlines.
- [ ] Use sentence case, labels of three words at most, and buttons that start with a verb.
- [ ] Keep the accent to links, actions, current or selected things, "you" and focus; gold to #1, Hebrew Dan and
      honours.
- [ ] Format numbers and dates with `fmt.js`, and right-align number columns.
- [ ] Put new copy through `t()` and add its Portuguese to `core/pt.js` (`node tools/i18n-check.mjs`).
- [ ] Give every control a visible focus, a keyboard path, and a 24px hit area (44px for primary touch controls).
- [ ] Reserve space while loading, and say "Loading…".
- [ ] Make empty states say what's empty, with at most one action.
- [ ] Write errors as problem, cause, fix.
- [ ] Put a reduced-motion rule next to every animation, with its `html[data-motion='reduce']` twin.
- [ ] Check at 375px and 1440px, in English and Portuguese, in Classic and in Tile (`?theme=tile`).

**Don't:**
- [ ] Hex values in components, or `style=""` in page JS (it may only carry a value from the data).
- [ ] Uppercase or letter-spaced labels, table headers included, or slogans under an H1.
- [ ] New boxes, card grids, `border-left` stripes, tinted panels or coloured borders to make something stand out.
- [ ] A second panel on a page, a panel on a list page, or a box around a table, a row list or a feed.
- [ ] Glows, coloured shadows, gradients, shimmer, pulses, glass or blur, anywhere.
- [ ] Anything that fades or slides in on scroll, or lifts on hover.
- [ ] Pills: fully round tags, status chips or toggles.
- [ ] Emoji before a heading, button, tab or status, or as a counter (🍌 aside).
- [ ] Numbers in the accent; countdowns as boxes; "01" step numbers; dots on timelines.
- [ ] A slogan headline, a grid of vanity totals or "how it works" steps on the home page.
- [ ] Chips as links or tags; a chip row above the H1.
- [ ] A second look for something §9 already has, or a size, radius or breakpoint off the scale.
- [ ] Colour as the only signal, or a second job for a colour.
- [ ] Rainbows on controls (osu!'s own data colours aside).
- [ ] Dashed borders as a private code.
- [ ] Pills for values osu! doesn't pill.
- [ ] Arrows after link text, ↗ included.
- [ ] Jokes in loaders, errors, empty states or buttons, or invented jokes.
- [ ] Needed explanations hidden in `title` tooltips.
- [ ] Type under 12px, or between scale steps.

---

## 14. Gaps in today's code

The `design-pass` branch (2026-10-26) applied this guide to the site:
- spacing tokens and classes in place of the static inline styles;
- every size on the scale, and labels in sentence case;
- osu!, grade, podium and Discord colours as tokens, and one job per colour (event squares, Compare, Wrapped, eyebrows,
  code, hero);
- contrast fixes for the slider track and the search field;
- 44px touch targets on touch screens;
- no pulses, shimmers, lifts or accent shadows;
- no side stripes, dashed borders or boxed status (the legend tag aside);
- four breakpoints, and no arrows after links;
- a plain "Loading…", and errors written as problem, cause and fix;
- quips only on the rare real-lore events, and no emoji in the activity feed;
- the "Fewer boxes" and "Quieter labels" overrides folded into their original rules.

The consistency pass (2026-11-10) took out what still read as generated, and made the rules checkable:
- the Top 10 pages, written after the design pass with their own stylesheet, are on the system: status in words, one
  tag, toggles at `--r-sm`, plain borders, figures in `--text`, the countdown as a strip, notes between hairlines, no
  emoji, the kind chips under the page head;
- nothing is translucent (the top bar, its menus, the ballot's bottom bar) and nothing fades up on scroll (the
  `.reveal` motion and its module are gone); the ladder no longer lifts on hover;
- table headers are sentence-case labels, the last uppercase on the site;
- steps are 1, 2, 3; the timelines have no dots; Records' "on this page" links are links, not chips;
- no emoji before links and no ↗ after them, on any page;
- the home page lost its hero (the three-line headline, the grid of totals) and its "How to join" steps: it opens with
  a normal page head, the totals in its one sentence, and the ladder (§9, Home page);
- the current tab's underline is a border (the inset shadow left a sliver beside some tabs);
- glyph and loader sizes sit on the scale; the Top 10's breakpoints are the site's;
- `tools/design-check.mjs` checks all of this in `npm test`.

The two themes (2026-12-08) made the look a choice, and gave five pages a panel:
- every colour, radius and family a rule reads is a token, so Tile is one token block and the few rules a token can't
  say (`assets/css/tile.css`); the jobs the themes colour differently have role tokens (§2);
- Home, the leaderboards, a map, a profile and Completion open with their panel (§9, The panel), each answering the
  signed-in visitor first; the completion goal is drawn as the wall, on Home and on its own page;
- tables, row lists, the activity feed and the command list lost their boxes: ruled rows on the ground (§5);
- the home page has one loud thing again, and it is data: the share cleared, not a slogan (§9, Home page);
- `tools/design-check.mjs` takes hex values in either theme's token block, and nowhere else.

Still open. Line numbers drift, so search for the selector.

1. **Some meaning is still only in `title` or `aria-label`.** The quieter `.diff-new` (no Portuguese scores yet) says
   why only in its label, and `posBadge()` puts "Position in Portugal" in `title`. The tags and "estimated" are
   toggletips now (`tipTag()`).
2. **One hex value outside `:root`:** the tile stroke in `ambience.css`. A `data:` URI can't read a variable; it's
   `--cat-c` by value.
3. **The Top 10's tabs sit above the H1**, because each of its views has its own H1; everywhere else tabs follow
   the page's one H1. One H1 for the section ("Top 10 of 2026") with the tabs under it would match.
4. **The Top 10 still boxes more than it needs:** a showcase entry, a ballot post and a result row are each a
   bordered card in a grid of cards. A post and a result row could be rows of one `.rows` list.
5. **The Top 10's styles live in `web/src/ui/top10-style.ts`**, not `site.css`. The check reads both; they can move
   as they are.

6. **Tile hasn't been seen on the Top 10's ballots and results**, which need the Top 10 API to draw. Their styles
   read tokens only, so they should follow; look when a ballot is open.
7. **The Players directory is a grid of cards** in both themes. A ruled list, as the leaderboards are, would match
   the rest.

Done since: the blocks once appended to `site.css` (search, "you", sign-in, the a11y fixes, goal, peek) sit in their
sections, with a Challenges section and a Utilities section last; rank links on stat tiles have a 45px-tall hit area and
heading links reach 44px on touch; spacing is on the scale everywhere (§4); tabs and top 5 lines read their figures apart from their names; the menu button, the
bacalhau loader and the flash easter egg calm down under reduced motion.

Allowed on purpose: fluid sizes made with `clamp()` (H1, stat values, Dan glyphs), each bounded by scale steps, and
what `tools/design-check.mjs` lists in `ALLOW`, each with its reason.

---

## Sources

All from https://www.foundations.unity.com/ (Editor Foundations, LTS 2022.3), read on 2026-10-26 and paraphrased.

**Read:**
- **Getting Started.**
- **Fundamentals:** Accessibility, Color Palette, Iconography, Interactions, Typography, UI Writing Guide, UX
  Essentials.
- **Patterns:** Authoring Flows, Content Organization, Contextual Tooling, Empty States, Errors and Messaging,
  Inheritance, Overlays, Project Settings & Preferences, Selection History Navigation, Windowing.
- **Components:** Button, Color Field, Dropdown, Foldout, Help Box, Label, List View, Multi-column Views, Numeric
  Field, Object Field, Progress Bar, Radio Button, Reorderable List, Scroll View, Search Field, Slider, Tab, Text
  Field, Toggle, Toolbar, Tooltip, Tree View.
- **Also:** Resources and Changelog.

**Not available:** the Copy Style Guide (docs-style-guide.unity.com) is Unity-internal (403). Contextual Help, Layouts,
Menus and Breadcrumbs are marked work in progress and have no pages.

| Carried over | Unity-Editor-specific, left out |
|---|---|
| Colour as role-named variables; flat depth from layers and borders; semantic colour; contrast ratios | The light theme, USS/IMGUI values, Editor blue (Rosa does its job here) |
| A small type scale, left alignment, sentence-case buttons | The 12px base and 18–20px control heights |
| Containers and rounded corners mean "interactive"; group with space first | Inspector paddings, foldout indents, override bars, inheritance |
| The state model; hiding versus disabling | Drag-and-drop zones, scrub-on-label, context menus |
| Empty states; problem, cause, fix; choosing the message form by scope | OS dialogs and button order, console logs, window banners |
| Tooltip length and naming; no icons in buttons | The PNG icon pipeline and the icon palette |
| The slider as one linear value with keyboard steps | Overlays, docking, window types, toolbars, Contextual Tooling, Selection History |
| Contrast, 44px targets, keyboarding, no flashing, the right loader | Unity's localisation tooling (the site has its own two-language `core/i18n.js`) |
