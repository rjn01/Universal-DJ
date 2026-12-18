---
name: Universal DJ
description: The club door at 1 a.m. Every set is a night you get let into; your set is a foil-edged admission ticket and each track a tear-off stub.
colors:
  velvet: "#3a0d14"
  velvet-deep: "#24070c"
  brass: "#c9a14a"
  brass-hi: "#f1d48a"
  brass-lo: "#7a5a1e"
  brass-deep: "#a98232"
  brass-line: "rgba(201, 161, 74, .42)"
  stock: "#f2eee6"
  sheet: "#fbf9f4"
  ink: "#141012"
  ink-2: "#4a3f40"
  ink-hover: "#2a2225"
  ink-line: "rgba(20, 16, 18, .16)"
  ink-placeholder: "#6b5f60"
  on-velvet-2: "rgba(242, 238, 230, .78)"
  on-velvet-3: "rgba(242, 238, 230, .62)"
  serial-oxblood: "#8a2a3a"
  clipboard-board: "#2b1a12"
  rope-crimson: "#c22a4c"
  rope-shadow: "#7d1129"
  uv: "#ff4d8d"
  stamp-ink: "#b0124f"
  rec-red: "#b3123c"
  print-green: "#1d6b43"
  print-amber: "#8a5a00"
  print-violet: "#5a3a8a"
  print-error: "#a3123a"
  good: "#7ee0a8"
  warn: "#ffc56b"
  bad: "#ff8a8a"
  band-techno: "#22e0ff"
  band-hardtechno: "#ff2d78"
  band-house: "#ffb020"
  band-metal: "#ff4d5e"
  band-rock: "#ff8a3d"
  band-dubstep: "#a855f7"
  band-dnb: "#3ddc97"
  band-electro: "#c8ff3d"
  band-ambient: "#7aa2ff"
typography:
  display:
    fontFamily: "Big Shoulders Display, Arial Narrow, Roboto Condensed, system-ui, sans-serif"
    fontSize: "clamp(44px, 7.4vw, 104px)"
    fontWeight: 900
    lineHeight: 0.9
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Big Shoulders Display, Arial Narrow, Roboto Condensed, system-ui, sans-serif"
    fontSize: "clamp(28px, 3.6vw, 46px)"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.02em"
  title:
    fontFamily: "Big Shoulders Display, Arial Narrow, Roboto Condensed, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: "0.04em"
  label-lg:
    fontFamily: "Big Shoulders Display, Arial Narrow, Roboto Condensed, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.08em"
  label:
    fontFamily: "Big Shoulders Display, Arial Narrow, Roboto Condensed, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.16em"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  sheet:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "24px"
rounded:
  band: "3px"
  sm: "4px"
  md: "6px"
  ticket: "8px"
  full: "50%"
spacing:
  xs: "6px"
  sm: "10px"
  md: "14px"
  lg: "18px"
  xl: "24px"
  section: "clamp(22px, 3vw, 36px)"
components:
  button-brass:
    backgroundColor: "{colors.brass}"
    textColor: "{colors.ink}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.sm}"
    padding: "16px"
  button-brass-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.stock}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "13px"
  button-line:
    backgroundColor: "transparent"
    textColor: "{colors.stock}"
    typography: "{typography.label}"
    rounded: "{rounded.band}"
    padding: "10px 14px"
  button-line-on-stock:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.band}"
    padding: "10px 14px"
  button-stub:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.stock}"
    typography: "{typography.title}"
    rounded: "{rounded.md}"
    padding: "18px 10px"
  button-stub-hover:
    backgroundColor: "{colors.ink-hover}"
  button-play:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.stock}"
    rounded: "{rounded.full}"
    size: "58px"
  wristband:
    textColor: "{colors.ink}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.band}"
    height: "46px"
    padding: "0 14px 0 0"
  segmented-option:
    backgroundColor: "transparent"
    textColor: "{colors.on-velvet-2}"
    typography: "{typography.label}"
    padding: "9px 14px"
  segmented-option-on:
    backgroundColor: "{colors.brass}"
    textColor: "{colors.ink}"
  run-sheet-stub:
    backgroundColor: "{colors.stock}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.sm}"
    padding: "14px 16px 14px 0"
  clipboard-sheet:
    backgroundColor: "{colors.stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  clipboard-field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.sheet}"
    rounded: "{rounded.sm}"
    padding: "14px 16px"
  door-sign:
    backgroundColor: "transparent"
    textColor: "{colors.on-velvet-2}"
    typography: "{typography.label}"
    rounded: "{rounded.band}"
    padding: "5px 10px"
---

# Design System: Universal DJ

## Overview

**Creative North Star: "The Guest List"**

The page is the club door at one in the morning. A velvet curtain is the ground, drenched edge to edge; brass is the hardware (rules, numerals, stanchion posts, the clipboard clip); and everything you hold is paper: a heavy admission ticket in warm stock and near-black ink, a ruled guest list on a clipboard, a run sheet of tear-off stubs. Colour arrives only the way it arrives at a real door: as the flat Tyvek wristband for your genre, a UV hand-stamp that glows once you are in, and a sliver of holographic foil on the edge of the ticket and the stub playing now.

The system is tactile and printed, not lit. Depth is paper lying on velvet and casting a shadow, never a glowing panel. Type is one condensed display face, Big Shoulders Display, set uppercase at exactly five sizes, with a quiet system face for running text. Density is moderate: one big ticket owns the first viewport, everything else stacks under the brass rope.

Motion has two sources only. Either the kick moves it (the live `--pulse` value written by the audio loop opens the curtain sheen, brightens the foil, swings the rope, rings the play button) or a physical gesture moves it (the stub tearing, the stamp landing, the ticket tilting toward the pointer). Nothing loops idly. The world refuses the dark neon dashboard with glowing panels that every music app ships.

**Key Characteristics:**
- Velvet oxblood ground with pleats, crushed-velvet nap and a pointer-following sheen.
- Brass as hardware: hairline rules, numerals, posts, the clip, the primary button.
- Paper you hold: ticket stock (#f2eee6) with real perforation notches, serials and ink (#141012).
- One display face, uppercase, five sizes; system-ui for prose.
- Genre colour lives only on the flat Tyvek wristband and the stub's printed genre name.
- Holographic foil on edges only: the ticket rim and the now-playing stub.
- Everything moves on the beat or on a gesture; reduced motion stills all of it.

## Colors

A drenched two-material palette, velvet and brass, with paper and ink laid on top and genre colour held back for the wristbands.

### Primary
- **Brass** (#c9a14a): the hardware colour. Hairline rules at 42% (brass-line), the primary "Mix the list" button (a brass-hi to brass to brass-deep gradient), the on state of the segmented switches, the wordmark's DJ plate, range tracks, post caps and the clipboard clip.
- **Brass Highlight** (#f1d48a): the lit edge of brass; gradient tops, the flip percentage readout, the caret, the colophon name, textarea focus ring.
- **Brass Shadow** (#7a5a1e) and **Brass Deep** (#a98232): the turned-away side of brass in gradients and post caps.

### Secondary
- **Velvet** (#3a0d14): the page ground and theme colour, drenched across the whole viewport under pleat shading.
- **Velvet Deep** (#24070c): the door bar, the html backdrop, the inner ring of focus indicators, inputs on velvet.
- **Rope Crimson** (#c22a4c) to **Rope Shadow** (#7d1129): the velvet rope slung between the two brass posts.

### Tertiary
- **UV Pink** (#ff4d8d): the live dot, the arc's active point, text selection, the glow of the hand-stamp. The only light-emitting colour in the system.
- **Stamp Ink** (#b0124f): the printed "Admitted" stamp itself, multiplied onto the stock.
- **Record Red** (#b3123c): the Rec button while recording, and nothing else.
- **Wristband colours** (techno #22e0ff, hard techno #ff2d78, house #ffb020, metal #ff4d5e, rock #ff8a3d, dubstep #a855f7, drum & bass #3ddc97, electro #c8ff3d, ambient #7aa2ff): one per genre, written to `--genre` when chosen. Unchosen bands are knocked back (saturate .55, brightness .8); the chosen band is full strength.

### Neutral
- **Ticket Stock** (#f2eee6): the ticket, run-sheet stubs, the clipboard sheet, the door-check card, the toast, and every line of text on velvet (as `--on-velvet`).
- **Sheet White** (#fbf9f4): the writable ruled field and inputs on the clipboard.
- **Ink** (#141012): all text on stock, the play button, the stub button.
- **Ink Hover** (#2a2225): ink buttons under the pointer.
- **Ink Grey** (#4a3f40): secondary text on stock: codes, field labels, artists.
- **Ink Line** (rgba(20, 16, 18, .16)): rules, dashed field dividers and ruled lines on paper.
- **Placeholder Ink** (#6b5f60): placeholder text on paper.
- **Velvet Text 2 / 3** (rgba(242, 238, 230, .78) / .62): secondary and tertiary text on velvet.
- **Serial Oxblood** (#8a2a3a): printed numerals on paper: run-sheet serials, guest-list indexes, the library count.
- **Clipboard Board** (#2b1a12): the hardboard ring around the guest list sheet.
- **Printed states** on paper: full length #1d6b43, preview or loose #8a5a00, generated #5a3a8a, error #a3123a. On velvet: good #7ee0a8, warn #ffc56b, bad #ff8a8a (door sign and warnings).

### Named Rules
**The Wristband Rule.** Genre colour appears only on the wristband chip, the stub's printed genre name and the pulse ring of the chosen band and stub. It never tints a panel, a heading or the ground.

**The Edge Foil Rule.** The holographic conic foil is a 3px rim, masked to the edge, on exactly two things: the ticket and the run-sheet stub playing now. Never a fill, never a text effect.

**The Printed Not Lit Rule.** On paper, state is printed ink (#1d6b43, #8a5a00, #5a3a8a, #a3123a); only UV pink is allowed to glow, and only on the beat.

## Typography

**Display Font:** Big Shoulders Display (variable 100 to 900, self-hosted latin and latin-ext subsets), with Arial Narrow, Roboto Condensed, system-ui
**Body Font:** system-ui (with -apple-system, Segoe UI, Roboto, Helvetica Neue)
**Sheet Font:** ui-monospace (with SF Mono, Menlo, Consolas), only for the writable guest list and the door-check log

**Character:** A tall, condensed poster face that reads like a club bill or a printed ticket, always uppercase, against a neutral system face that keeps prose and track metadata quiet.

### Hierarchy
- **Display** (900, clamp(44px, 7.4vw, 104px), line-height .9, uppercase): the now-playing title on the ticket. Before a set it grows to the door's welcome line.
- **Headline** (900, clamp(28px, 3.6vw, 46px), line-height 1, uppercase): section heads on velvet (Pick your wristband, Guest list, Tonight's run), ticket field values (BPM, key, gate, energy), the door-check heading, the stub's genre before a set.
- **Title** (900, 22px, line-height 1.05, uppercase): run-sheet stub titles and serials, the stub's genre, the wordmark, the stamp.
- **Label Large** (800 to 900, 16px, letter-spacing .08em, uppercase): wristband names, the brass button, guest-list indexes, drop-zone heading, the clock.
- **Label** (700 to 800, 13px, letter-spacing .12em to .22em, uppercase): every small printed line: ticket codes, field names, button text, door sign, switches, facts, sub-heads.
- **Body** (400, 15px, line-height 1.55): descriptions, artists, transition reasons, guest-list titles (650 at 14px), hints (13px). Descriptions cap at 46ch.
- **Sheet** (400, 14px, 24px line pitch): the writable guest list, its line pitch matching the ruled background.

### Named Rules
**The Five Sizes Rule.** The display face is set at --s-1 to --s-5 and nowhere else. A new element picks one of the five; it does not introduce a sixth.

**The Uppercase Bill Rule.** Display text is always uppercase and always tracked for its size: tight (-.01em) at the top, wide (.16em to .22em) at 13px. Mixed-case display text does not occur.

**The Tabular Numerals Rule.** Every number that changes while you listen (serials, BPM, clock, facts, indexes) uses tabular figures.

## Layout

A single column, max 1280px, centred, with fluid gutters (clamp(14px, 3vw, 40px)) and section gaps of clamp(22px, 3vw, 36px). Order: the sticky door bar (brand left, door sign and actions right, brass hairline under it); the booth (the ticket, then the full-width rope and posts under it); the wristband studio; then the workspace.

The workspace is two equal columns before a set (guest list, run sheet). Once a set exists it becomes 1.45fr / minmax(320px, 1fr), with the studio moved into a boxed side column. At 1020px and below the workspace stacks to one column.

The ticket is a two-column grid: body plus a stub of clamp(120px, 15vw, 190px). At 720px and below the stub drops beneath the body, the perforation turns horizontal, the notches move to the shared edge, the tilt eases from -1.1deg to -.6deg, the ticket fields go two-by-two, wristbands go two-up, switches go full width, and the door keeps only Share.

Spacing runs on a small, even-leaning rhythm: 6, 10, 12, 14, 16, 18 and 24px inside components, fluid clamps between sections.

## Elevation & Depth

Depth is physical: paper and brass lying on velvet and throwing soft, warm-black shadows (rgba(8, 1, 3, ...)). Nothing glows except UV on the beat. The velvet itself carries depth through pleat shading, a floor shadow and a pointer sheen, and the ticket adds a slight 3D tilt toward the pointer.

### Shadow Vocabulary
- **Ticket drop** (`filter: drop-shadow(0 26px 34px rgba(8, 1, 3, .55)) drop-shadow(0 3px 4px rgba(8, 1, 3, .4))`): the main ticket. A filter, so the perforation notches cast correctly.
- **Lifted paper** (`box-shadow: 0 14px 26px rgba(8, 1, 3, .45)`): the run-sheet stub playing now.
- **Clipboard** (`box-shadow: 0 0 0 10px #2b1a12, 0 0 0 11px rgba(201, 161, 74, .35), 0 24px 44px rgba(8, 1, 3, .55)`): the hardboard ring, its brass edge and the board's shadow.
- **Brass plate** (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, .5), inset 0 -2px 0 rgba(0, 0, 0, .2), 0 8px 22px rgba(0, 0, 0, .35)`): the brass button and the clip.
- **Worn band** (`box-shadow: 0 10px 22px rgba(8, 1, 3, .45)`): the chosen wristband, lifted and rotated -1deg.
- **Pulse ring** (`box-shadow: 0 0 0 calc(var(--pulse) * 4px to 7px) <colour at 12 to 40%>`): play button, stub, chosen band and live dot breathing with the kick.
- **Floating card** (`box-shadow: 0 30px 80px rgba(0, 0, 0, .6)`): the door-check dialog; the toast uses 0 14px 40px rgba(0, 0, 0, .5).

### Named Rules
**The Paper On Velvet Rule.** Shadows are soft, warm-black and fall downward from paper or brass. No hard offset shadows, no coloured glows except UV and the pulse ring.

**The Beat Or Gesture Rule.** Anything that moves is driven by --pulse (the kick) or by a gesture (tear, stamp, tilt, press). No idle loops, no ambient animation. Under prefers-reduced-motion every animation and transition is removed and the ticket keeps only its static -1.1deg tilt.

## Shapes

Corners are small and physical: 3px for bands, door signs and line buttons; 4px for the brass button, sheets, fields and run-sheet stubs; 6px for the stub button and boxed side panels; 8px for the ticket and the door-check card; full circles only for the play and stop buttons, the live dot and the brass post caps.

Paper has real cuts. The ticket body and stub each carry two 14px half-circle perforation notches masked out of their shared edge, with a dotted perforation line (1.2px dots on a 9px pitch) between them. Run-sheet stubs carry the same dotted perforation 56px in, between the serial and the body; a stub that has played is torn along a ragged zig-zag mask that removes its serial, dims to 55% and slides left.

The wristband is a flat matte rectangle with a squared snap tab: a darker 30px end with one flat rivet and a dashed seam. Brass posts are 20px rounded rectangles with radial-lit caps; the rope is a sagging crimson curve that stretches on the kick.

## Components

### Buttons
Tactile and printed: brass for the one main action, hairlines for everything else, ink on paper.
- **Shape:** brass and fields 4px; line buttons 3px; the stub 6px; transport circles.
- **Brass (primary):** full-width "Mix the list"; brass-hi to brass to brass-deep gradient, ink text in Label Large at .22em tracking, 16px padding, brass-plate shadow. Hover brightens to 1.07; press drops 1px; disabled is 45% with desaturated brass. The quiet variant is a hairline outline at 13px padding.
- **Line:** transparent with a brass-line hairline, Label text in stock, 10px 14px. Hover turns the hairline solid brass over a 10% brass wash. On paper the same button prints in ink with a 30% ink hairline.
- **Stub (signature):** the ticket's right end is the primary action. Ink plate, stock text, the genre printed in its wristband colour at Title size; lifts 2px on hover; breathes with a genre-coloured pulse ring. Pressing it adds the tear: the stub swings 18px out and 7deg over .7s while the instant set is fetched. Once a set exists the stub carries the UV stamp and a small "Another" button.
- **Transport:** a 58px ink circle for play (SVG glyphs from the authored icon set), a 42px outlined circle for stop, both on the ticket; Rec turns record red while recording.

### Chips (Wristbands)
- **Style:** flat matte Tyvek strip, 46px tall, 3px corners, filled with the genre colour; a 30px snap tab with a flat rivet on the left; the name in Label Large ink, the BPM range at 12px beneath.
- **State:** unchosen bands are knocked back (saturate .55, brightness .8), hover recovers some colour and lifts 2px; the chosen band is full colour, lifted 3px, rotated -1deg, shadowed, with a pulse ring. They are a radiogroup with roving tabindex.

### Segmented Switches (Scene, Length)
- **Style:** a hairline brass box with hairline dividers; each option is a Label line over a 12px system-face hint (any language, Hindi · Punjabi, ...).
- **State:** the chosen option fills with brass (brass-hi to brass) and prints in ink; focus is an inset stock ring.

### Cards / Containers
- **The ticket:** stock paper with a faint top sheen and a 4px paper grain, 8px outer corners, perforated stub, foil rim, ticket drop shadow, tilting toward the pointer.
- **The guest list (clipboard):** a stock sheet with a 10px hardboard ring, a brass hairline and a brass clip (150 by 38px, with a slot) overhanging the top edge. Everything on it prints in ink; numerals in serial oxblood.
- **The run sheet:** not a box. Stubs lie straight on the velvet, 10px apart, each a stock strip with a perforated serial column.
- **Side studio:** after a set, the wristbands live in a velvet-deep box with a brass hairline and 6px corners.

### Inputs / Fields
- **Guest list field:** sheet-white paper ruled every 24px with ink lines, 1px ink inset border, 4px corners, monospaced text on the rule pitch. Focus: velvet-deep then brass-hi rings (on the clipboard, stock then ink).
- **Selects and number inputs:** 3px corners, hairline border; on the clipboard sheet-white with a 30% ink hairline.
- **Range:** a 4px brass-lo to brass-hi track with a 16px stock thumb; on the ticket an ink track and ink thumb.
- **Drop zone:** a dashed hairline strip that goes solid with a faint wash while a file is over it.

### Navigation (the door)
Sticky door bar in velvet-deep at 96 to 78% with a 10px backdrop blur and a brass hairline. The wordmark is UNIVERSAL in stock beside DJ on a brass plate. The door sign is a 3px hairline tag in Label type that prints the app's state in words, in stock at 78% at rest and in good, warn or bad (with a matching hairline) when ready, busy or failing.

### Run-Sheet Stub (signature)
One per track: a 56px serial column (Title size, serial oxblood), a dotted perforation, then the title, the artist, a line of printed facts separated by dots (fidelity in printed-state ink, duration, BPM, key, pitch), and the transition into the next track with its SVG icon and the reason. Artist credit links print as underlined Label text. The playing stub slides 6px right, lifts, and wears the foil rim; played stubs are torn off.

### Icons
One authored set on a 24px grid: 1.75 stroke, round caps and joins, currentColor; play, pause, stop, close, out-link, and one glyph per transition (blend, filter, echo, drop, cut). Glyph characters never stand in for icons.

## Do's and Don'ts

### Do:
- **Do** drench the ground in velvet (#3a0d14) with pleats and nap; the page never sits on flat black or grey.
- **Do** put text on velvet in ticket stock (#f2eee6) or its 78% and 62% tints, and text on paper in ink (#141012) or ink grey (#4a3f40).
- **Do** set every display line in Big Shoulders Display, uppercase, at one of --s-1 to --s-5.
- **Do** carry state on paper as printed ink and on velvet as a hairline tag in good, warn or bad.
- **Do** drive motion from --pulse or a gesture, ease with cubic-bezier(.16, 1, .3, 1), and remove it under prefers-reduced-motion.
- **Do** give anything you hold real paper behaviour: perforation notches, dotted tear lines, torn edges, serials.
- **Do** draw icons from the authored 24px, 1.75-stroke SVG set.

### Don't:
- **Don't** build glowing neon panels, glassy dashboards or coloured glows; the world is printed, not lit, and only UV pink glows, on the beat.
- **Don't** spread genre colour beyond the wristband, the stub's genre name and their pulse rings.
- **Don't** fill a surface with foil or use it on text; it is an edge on the ticket and the playing stub only.
- **Don't** add a second display face, a sixth display size or mixed-case display text.
- **Don't** add idle loops (spinners, marquees, ambient drift); a busy state is a printed word or a progress bar.
- **Don't** use glyph characters as icons.
- **Don't** box the run sheet; its stubs lie on the velvet.
