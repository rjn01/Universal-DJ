---
name: Universal DJ
description: A neon DJ booth floating in space — any song, any genre, full length.
colors:
  void-black: "#05050a"
  deep-space-indigo: "#05030f"
  starlight: "#ecebf4"
  haze-grey: "#8b89a1"
  dust-grey: "#5d5b70"
  hairline: "rgba(255, 255, 255, .085)"
  hairline-strong: "rgba(255, 255, 255, .18)"
  console-glass: "rgba(16, 16, 25, .74)"
  orbital-glass: "rgba(10, 10, 30, .36)"
  well: "rgba(0, 0, 0, .35)"
  stage-magenta: "#ff2d78"
  nebula-violet: "#a855f7"
  readout-cyan: "#22e0ff"
  acid-lime: "#c8ff3d"
  live-green: "#3ddc97"
  cue-amber: "#ffb020"
  clip-red: "#ff4d5e"
  preview-gold: "#ffd27a"
  ink-on-neon: "#08080f"
  genre-techno: "#22e0ff"
  genre-hardtechno: "#ff2d78"
  genre-house: "#ffb020"
  genre-metal: "#ff4d5e"
  genre-rock: "#ff8a3d"
  genre-dubstep: "#a855f7"
  genre-dnb: "#3ddc97"
  genre-electro: "#c8ff3d"
  genre-ambient: "#7aa2ff"
typography:
  display:
    fontFamily: "Inter, Helvetica Neue, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "clamp(26px, 4.4vw, 46px)"
    fontWeight: 900
    lineHeight: 1.02
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Inter, Helvetica Neue, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "19px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.16em"
  title:
    fontFamily: "Inter, Helvetica Neue, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "13.5px"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "Inter, Helvetica Neue, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Inter, Helvetica Neue, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "0.16em"
  readout:
    fontFamily: "ui-monospace, SF Mono, JetBrains Mono, Menlo, Consolas, monospace"
    fontSize: "clamp(17px, 2vw, 22px)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.02em"
  mono:
    fontFamily: "ui-monospace, SF Mono, JetBrains Mono, Menlo, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0.08em"
rounded:
  xs: "6px"
  sm: "10px"
  md: "12px"
  lg: "14px"
  panel: "18px"
  dialog: "20px"
  pill: "99px"
  round: "50%"
spacing:
  xs: "7px"
  sm: "10px"
  md: "12px"
  lg: "16px"
  xl: "22px"
  panel: "clamp(16px, 2.4vw, 26px)"
components:
  button:
    backgroundColor: "rgba(255, 255, 255, .05)"
    textColor: "{colors.starlight}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "12px 18px"
  button-ghost:
    backgroundColor: "rgba(255, 255, 255, .03)"
    textColor: "{colors.starlight}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "12px 18px"
  button-tiny:
    backgroundColor: "rgba(255, 255, 255, .03)"
    textColor: "{colors.starlight}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  button-play:
    backgroundColor: "{colors.stage-magenta}"
    textColor: "#ffffff"
    rounded: "{rounded.round}"
    size: "58px"
  button-transport:
    backgroundColor: "rgba(255, 255, 255, .05)"
    textColor: "{colors.starlight}"
    rounded: "{rounded.round}"
    size: "42px"
  button-mix:
    backgroundColor: "{colors.stage-magenta}"
    textColor: "{colors.ink-on-neon}"
    rounded: "{rounded.md}"
    padding: "18px"
  button-instant:
    backgroundColor: "{colors.genre-techno}"
    textColor: "{colors.ink-on-neon}"
    rounded: "{rounded.md}"
    padding: "15px 22px"
  chip-genre:
    backgroundColor: "rgba(255, 255, 255, .03)"
    textColor: "{colors.starlight}"
    rounded: "{rounded.lg}"
    padding: "12px 14px"
  pill-status:
    backgroundColor: "rgba(255, 255, 255, .03)"
    textColor: "{colors.haze-grey}"
    typography: "{typography.mono}"
    rounded: "{rounded.pill}"
    padding: "6px 11px"
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.starlight}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    padding: "9px 11px"
  meter:
    backgroundColor: "rgba(255, 255, 255, .035)"
    textColor: "{colors.readout-cyan}"
    typography: "{typography.readout}"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
  panel:
    backgroundColor: "{colors.orbital-glass}"
    textColor: "{colors.starlight}"
    rounded: "{rounded.panel}"
    padding: "{spacing.panel}"
---

# Design System: Universal DJ

## Overview

**Creative North Star: "The Orbital Booth"**

Universal DJ is a DJ booth floating in deep space. A living backdrop (starfield, drifting nebulae, a ringed planet with an astronaut and aliens dancing around it) sits behind frosted glass consoles, and the party stays visible through the controls. The interface is the booth's instrument panel: dark, glassy, lit from inside by magenta, violet and cyan, and alive with the music. The bass drives a pulse (`--pulse`) that makes the booth glow breathe.

Glow and haze carry the mood across the whole page. Panels bloom softly, primary actions burn with gradient neon, and the selected genre tints the studio with its own colour. Inside that atmosphere, everything a DJ reads is precise hardware: uppercase tracked labels, monospaced readouts for BPM, key and time, small radii on inputs, and a tight press response on every control. Two skins share one structure. **Space** (the default) shows the orbital scene through clearer glass; **Club** dims the scene behind denser console glass.

The system is dense but readable: a booth (now playing, waveform, transport), a studio strip (genre, length, flip), and a two-column working area (crate and set plan) that stacks on phones.

**Key Characteristics:**
- Near-black space backdrop (#05050a) with an animated scene behind translucent glass panels.
- A magenta → violet → cyan gradient is the brand signature, on the mark, the waveform, the Mix button and the seek track.
- Each genre has its own accent (`--genre`) that recolours the studio, the Instant button and the selected chip.
- Uppercase, widely tracked labels in a heavy weight; monospaced numerals for every measurement.
- Glow-rich: coloured blooms, gradient text, pulsing live states.
- Motion is ambient and slow in the scene, and quick (80–150 ms) on controls. All of it switches off under reduced motion.

## Colors

A void-dark base lit by three stage colours (magenta, violet, cyan), with status colours borrowed from mixer hardware and a nine-colour genre spectrum.

### Primary
- **Stage Magenta** (`stage-magenta`): the heat of the booth. Start of the brand gradient, the Play button fill, the overlay kicker, the waveform's played portion, and the shadow tint under primary actions.
- **Nebula Violet** (`nebula-violet`): the middle of the brand gradient. Also used for transition chips in the set plan and for "generated" track states.
- **Readout Cyan** (`readout-cyan`): what the booth reads out. Meter numerals, the active energy-arc dot, the playhead, the brand "DJ" wordmark, focus rings, and the end of the brand gradient.

### Secondary
- **Genre Spectrum** (`genre-*`): one accent per genre. Techno cyan, Hard Techno magenta, House amber, Metal red, Rock orange, Dubstep violet, Drum & Bass green, Electro lime, Ambient periwinkle. Exactly one is live at a time as `--genre`; it tints the studio glow, the selected genre chip, the length control's active hint, the flip readout and the Instant button.

### Tertiary
- **Acid Lime** (`acid-lime`): a rare highlight on decorative scene details and the Electro genre. Never used for text on light surfaces.

### Neutral
- **Void Black** (`void-black`): page background and the Club skin's scene.
- **Deep Space Indigo** (`deep-space-indigo`): base of the Space skin's scene, under the nebula gradients.
- **Console Glass** (`console-glass`): Club-skin panel fill.
- **Orbital Glass** (`orbital-glass`): Space-skin panel fill. Thinner, so the party reads through.
- **Well** (`well`): recessed fills for inputs, the textarea, the segmented control and the waveform.
- **Starlight** (`starlight`): primary text.
- **Haze Grey** (`haze-grey`): secondary text, artist names, inactive controls.
- **Dust Grey** (`dust-grey`): tertiary text, captions, indices, placeholders.
- **Hairline** / **Hairline Strong** (`hairline`, `hairline-strong`): 1px panel and control borders. Strong is for buttons and pills.
- **Ink on Neon** (`ink-on-neon`): text on gradient or neon fills (Mix it, Instant set).

### Status
- **Live Green** (`live-green`): set ready, now-playing dot, full-length tracks.
- **Cue Amber** (`cue-amber`): busy states and warnings (set plan warnings, warp notes).
- **Clip Red** (`clip-red`): errors and the recording state.
- **Preview Gold** (`preview-gold`): 30-second preview tracks. Distinct from amber so "preview" never reads as a warning.

### Named Rules
**The Three Stage Lights Rule.** Brand surfaces use the magenta → violet → cyan gradient in that order and direction (left to right, or 100–140° diagonal). Never reorder it and never add a fourth stop.

**The One Genre Rule.** Only one genre accent is live at a time, and it lives in `--genre`. Components that react to the genre read the variable; they never hard-code a genre hex.

**The Status Means Status Rule.** Green, amber, red and gold are reserved for state (ready, busy, error, preview). Never use them as decoration outside the genre spectrum.

## Typography

**Display Font:** Inter (with Helvetica Neue, system-ui fallback; no webfont is loaded, so the system sans usually renders)
**Body Font:** the same sans stack
**Label/Mono Font:** ui-monospace (with SF Mono, JetBrains Mono, Menlo, Consolas)

**Character:** A heavy, tightly set sans for names and big moments, paired with a monospace that makes every number feel like a hardware readout.

### Hierarchy
- **Display** (900, clamp(26px, 4.4vw, 46px), 1.02): the now-playing track title only. Rendered as gradient text (white → lavender → ice cyan).
- **Headline** (900, 19px, 0.16em tracking): the wordmark. At the same size and weight 800 with no tracking, it is the overlay heading.
- **Title** (650–800, 13–13.5px): track titles in the crate and plan, and genre chip names.
- **Body** (400, 15px, 1.55): running text, the artist line (13–16px, Haze Grey) and hints (12px).
- **Label** (800, 9–12px, 0.14–0.3em tracking, uppercase): every button, panel head, meter caption and section kicker.
- **Readout** (mono 700, clamp(17px, 2vw, 22px), cyan): BPM, key, Camelot and energy meters.
- **Mono** (mono, 10–13px): clocks, status pills, crate sub-lines, plan metadata, textarea input and the log.

### Named Rules
**The Numbers Are Hardware Rule.** Every measurement (BPM, key, time, percent, bar count) is set in the monospace stack. Never set a number in the sans.

**The Shouted Label Rule.** Labels are uppercase with at least 0.14em tracking at weight 800. Sentence-case is reserved for content (titles, artists, descriptions, hints).

## Layout

- A single centred column, at most 1320px wide, padded clamp(14px, 3vw, 34px) at the sides, with 16–22px gaps between panels.
- Order from top: a sticky top bar, the **booth** (full width), the **studio** strip (full width), then a two-column **grid** (crate 1.08fr, set plan 0.92fr) that becomes one column below 1020px.
- Panels pad clamp(16px, 2.4vw, 26px). Inside them the rhythm is 7–16px: lists gap 7px, rows 10–12px, sections 14–16px.
- The genre chips auto-fill in tracks of at least 118px. At 640px and below they become a fixed 3-column grid with the icon centred over the name.
- Breakpoints: 1020px (grid stacks), 900px (the scene shrinks), 640px (phone: segmented control and Instant button go full width, a minor dancer is hidden).
- The scene is fixed and full-viewport behind everything. The ringed planet anchors the bottom-right corner and scales with the viewport.

## Elevation & Depth

Depth comes from layered glass over a lit scene, not from flat surfaces. Every panel is translucent and blurred, with a large, soft drop shadow, a 1px inner highlight on its top edge, and (in Space) a faint violet bloom. Primary actions throw coloured light: magenta under Play and Mix, cyan on hover, the genre colour under Instant. Live elements glow (the playhead, the active arc dot, the seek thumb, the now-playing dot), and the booth's background glow scales with the bass.

### Shadow Vocabulary
- **Console float** (`0 24px 60px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.05)`): Club panels.
- **Orbital float** (`0 24px 60px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.06), 0 0 50px rgba(120,90,255,.08)`): Space panels.
- **Dialog lift** (`0 30px 90px rgba(0,0,0,.7), 0 0 60px rgba(168,85,247,.12)`): the production overlay card.
- **Magenta throw** (`0 10px 34px rgba(255,45,120,.4)`): the Play button. A softer version (`0 14px 40px rgba(255,45,120,.3)`) sits under Mix it.
- **Genre throw** (`0 12px 36px color-mix(in srgb, var(--genre) 35%, transparent)`): the Instant button and the selected genre chip.
- **Readout glow** (`0 0 12px rgba(34,224,255,.9)`): slider thumbs and live dots.
- **Focus halo** (`0 0 0 3px rgba(34,224,255,.1)` with a cyan border): focused fields.

### Named Rules
**The Lit From Within Rule.** Coloured shadows take the colour of the element casting them (magenta under magenta, the genre colour under genre). Grey shadows are only for panel float.

**The Glass Over Party Rule.** Panels are never opaque. In Space, the scene must stay visible through every panel (fill alpha ≤ 0.4, blur ≤ 3px); in Club, alpha ≤ 0.75.

## Shapes

Soft-cornered rectangles throughout, with radii that grow with the size of the container: 6px for metadata tags, 10px for small buttons and inputs, 12px for buttons, list items and the waveform well, 14px for meters, genre chips, the textarea and the segmented control, 18px for panels, and 20px for the dialog. Fully round shapes are reserved for transport controls (Play, Stop), slider thumbs and dots. Pill shapes are for status, toasts and transition chips. Borders are always 1px hairlines; a dashed hairline marks the file drop zone. The brand mark is a pair of opposing right triangles (◢◤) set in the brand gradient.

## Components

### Buttons
- **Shape:** gently rounded (12px). Tiny buttons are 10px.
- **Default:** a faint vertical white gradient (8% → 2%) with a strong hairline border, Starlight text, and the uppercase Label style (11px / 800 / 0.16em).
- **Ghost:** the same, with a flat 3% white fill.
- **Hover / Active:** lifts 1px and the border brightens to 34% white; on press it scales to 0.985. Transitions run 80–150 ms. Disabled buttons drop to 34% opacity.
- **Primary actions** are the exception to hardware restraint, filled with glowing gradients:
  - **Mix it:** full width, the three-colour brand gradient, Ink on Neon text, a magenta throw.
  - **Instant set:** the genre colour fading toward white, with a genre throw.
  - **Play:** a 58px magenta → violet circle with a magenta throw.

### Chips
- **Genre chip:** a 14px-radius tile with an icon in the genre colour (with a matching glow), the genre name (13px / 800) and its BPM range in mono. When selected, the border, a 1px ring, a 13% genre tint and a genre throw all take the genre colour. On hover it lifts 2px and the border warms toward the genre colour.
- **Status pill:** a mono uppercase pill. Neutral at rest; green, amber or red fills at 8% for ready, busy and error.
- **Crate state tag:** a mono uppercase pill: green "full", gold "preview", amber "loose", violet "generated", red "failed".
- **Transition chip:** a violet pill with a glyph (⇄ ≋ ↝ ⇩ ✂) and the transition name.

### Cards / Containers
- **Corner Style:** 18px.
- **Background:** Orbital Glass in Space, Console Glass in Club. Blur is 3px in Space and 16px in Club.
- **Shadow Strategy:** Orbital or Console float (see Elevation & Depth).
- **Border:** a 1px hairline, tinted lavender (`rgba(160,160,255,.2)`) in Space.
- **Internal Padding:** clamp(16px, 2.4vw, 26px).

### Inputs / Fields
- **Style:** a recessed Well fill, 1px hairline border, 10px radius (14px for the textarea), mono 13px text, Dust Grey placeholders.
- **Focus:** the border shifts to 50% cyan with a 3px cyan halo.
- **Range sliders:** a 5px brand-gradient track at 65% opacity and a 15px white thumb with the readout glow.
- **Segmented control:** a recessed Well track with a 4px inset. The active segment gets a 9% white fill and a hairline ring, and its hint turns the genre colour.

### Navigation
- **Top bar:** sticky, with a dark gradient fading downward, blur 14px and a hairline bottom border. The brand sits left (gradient ◢◤ mark plus a tracked wordmark with "DJ" in cyan, and a tiny uppercase tagline). Tiny ghost buttons and the status pill sit right.

### Meter (Signature Component)
A 14px-radius readout tile: a big cyan mono number over a 9px uppercase Dust Grey caption. Four of them (BPM, key, Camelot, energy) report what you hear right now, after warping.

### Waveform Well (Signature Component)
A recessed 14px-radius well holding the set's overview waveform. Bars not yet played are 16% white; played bars light up in the vertical magenta → violet → cyan gradient. The playhead is a thin cyan-to-magenta line. Faint marks every 16 bars show phrasing.

## Do's and Don'ts

### Do:
- **Do** keep the space scene visible behind every panel. Glass, not cards.
- **Do** set every number (BPM, key, time, %, bars) in the monospace stack. Readouts are cyan.
- **Do** route any genre-reactive colour through `var(--genre)`.
- **Do** give primary actions (Play, Mix it, Instant set) a gradient fill and a coloured throw shadow of their own colour.
- **Do** keep labels uppercase, heavy (800) and tracked at 0.14–0.3em.
- **Do** honour `prefers-reduced-motion`: the scene, pulses and transitions all stop.

### Don't:
- **Don't** make panels opaque or replace the glass with solid cards.
- **Don't** reorder the magenta → violet → cyan gradient or add stops to it.
- **Don't** use the status colours (green, amber, red, gold) as decoration.
- **Don't** set numerals in the sans or labels in sentence case.
- **Don't** introduce a light theme surface. Both skins are dark (`color-scheme: dark`).
