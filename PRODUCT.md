# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

No single primary audience is decided yet; three are served equally and future work should not quietly optimise for one at the expense of the others (open decision):

- **Casual listeners** who want a mix for a party, workout or gaming session from songs they like, with no DJ skill: tap a genre or paste a list, press play.
- **Social creators** who flip songs into another genre and share the result (a recording, or the set link).
- **Bedroom DJs** who want tempo- and key-aware set planning, explained transitions, and exports to practise with.

## Product Purpose

Universal DJ turns a playlist, the user's own audio files, or a single tap on a genre into a continuous, beat-matched DJ set, rebuilt in a chosen genre (techno, hard techno, house, metal, rock, dubstep, drum & bass, electro, ambient), and plays it in the browser. Success is a set that sounds like a DJ made it: songs in a sensible order, locked to one tempo, with deliberate transitions, at a length the listener chose.

## Positioning

**A real DJ brain.** Neighbouring "remix" toys apply an effect to one song; Universal DJ plans a set the way a DJ does and can explain every decision:

- harmonic (Camelot key) ordering polished against an energy arc (peak, slow build, journey, steady);
- tempo locking with half/double-time awareness instead of chipmunk speed changes;
- a chosen transition per handover (long blend, filter sweep, echo out, hard drop, cut) with the reason shown;
- full-length, beat-matched sets, not 30-second snippets.

Genre flip, one-tap instant sets and the free in-browser model are real capabilities that support this claim; they are not the claim.

## Operating Context

- Input arrives as pasted tracklists (copied from Spotify, YouTube, comments, OCR), Spotify/YouTube track links (title read via oEmbed), dropped local audio files, or an instant-set tap that pulls trending tracks for the genre from Audius.
- Output is played in the page (the booth: now playing, waveform, transport), optionally recorded to a file or exported as WAV (Quick sets download instantly; Club/Full sets bounce on demand, up to 20 minutes), and shared as a URL that encodes the set recipe, not audio.
- Used on desktop and phones; installable as a PWA; lock-screen media controls and arrow-key track skipping are supported.

## Capabilities and Constraints

- Set lengths: **Quick** (~30 s per track, rendered offline, instant WAV), **Club** (~2 min per track) and **Full songs** (whole tracks); Club and Full stream live from compressed audio so long sets don't exhaust memory, and can be bounced to WAV on demand (first 20 minutes) or recorded in full with ● rec.
- Audio sources, in order: the user's own files → full-length artist-licensed streams (Audius, key-less; Jamendo when the user supplies a client id) → 30-second iTunes previews → a built-in synth fallback, so a set always plays.
- A synthesised drum/bass bed per genre (groove, kit, tempo pocket) plays under the songs; a "flip" amount controls how strongly genre effects colour the songs themselves.
- Analysis (BPM, key, energy) runs in the browser; a shared set link re-renders from whatever audio the opener can legally access.
- Terminology in use: crate (input list), set plan, energy arc, flip, booth, instant set, recipe (a shared set).

## Brand Commitments

- **Legal-only audio.** Audio comes only from the user's own files, artist-licensed streams (Audius, Jamendo) or official previews. No YouTube or other ripping/downloading of copyrighted audio. Artists are credited and linked when their streams are used.
- **No backend, free.** The product stays a static site that runs entirely in the browser: no accounts, no uploads, no server costs. Shared sets travel as links.

Not binding (incumbent, may change): the "Universal DJ" name and ◢◤ mark, and the space-party scene (Saturn, astronaut, aliens) with the club theme as alternate.

## Evidence on Hand

- A working implementation in this repo (`index.html`, `src/`, `css/styles.css`) with a test suite (`tests/`).
- App icons in `assets/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) and `assets/banner.svg`.
- No user testimonials, usage numbers, download counts, press or partnerships exist. Do not fabricate any of them.

## Product Principles

1. **Explain the mix.** Every ordering, tempo and transition decision is visible and has a reason a listener can read.
2. **Sound like a DJ, not a filter.** Prefer musically correct choices (key, phrase, half-time) over louder effects.
3. **Always play something.** Every input path degrades to playable audio rather than an error.
4. **Respect the artists.** Licensed sources only, credit always, never redistribute audio we don't own.
5. **Zero friction, zero cost.** No sign-up, no upload, no wait for a server.
