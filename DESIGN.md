# Mesh design rules

Mesh 3 follows the Least Action design rules. This file is the living spec. Change it when a rule changes.

## Rules
1. **One thing in focus.** On Djay, the song playing (left column); the right column only offers the saved transitions out of it. In a list, the row under the pointer or keyboard: it rises to Ink, the others drop to Ink 3, and a Signal square sits beside it.
2. **In order.** Top to bottom: song, waveform, controls, mixes you know, next songs.
3. **Hidden until asked.** Menu, Search and Filter replace the page in one layer (`Esc` closes). Row actions open in place. Tag preview, queue and shortcuts are `<details>`.
4. **No decoration.** No cards, borders, shadows or gradients. The only lines are functional: the waveform, the playhead, cue marks and the rule under text fields.
5. **Spend little.** No framework, no build step. Two self-hosted fonts (about 52 KB). Images only where they carry content: artwork.

## Controls (owner's choice, Mesh 3.5)
Buttons are clean buttons, not bare words. The main action uses a solid Ink fill. Other actions, chips and small tools use a soft fill (Ink at 8%). Buttons have square corners (4 px). Play/pause, ±10 s and Filter are bare icons, not buttons. There are still no borders or shadows, with one exception: the column-header menu floats over the list, so it gets a soft shadow. Column headers are Mono capitals with a 1 px rule under them. The menu for a rating column opens upwards, as a vertical list over the rows above, and takes no space in the page.

## Colour
| Role | Dark | Light |
|---|---|---|
| Background | `#0B0B0A` | `#FAFAF8` |
| Ink | `#ECECE7` | `#121211` |
| Ink 2 | `#8E8E87` | `#66665F` |
| Ink 3 | `#4A4A45` | `#B9B9B2` |
| Signal | `#FF4F00` | `#FF4F00` |
| Hot (fire icon only) | `#E9A23B` | `#B86B12` |
| Cold start (snowflake only) | `#79B8E8` | `#2F78B5` |

The waveform shows 8 bars around a fixed playhead and scrolls, as on a DJ deck. Bar lines and beat ticks are Ink 3. The whole song is one functional 2 px line below it. It is coloured like Serato's: red is lows, green is mids, blue is highs. This is data, not decoration. The part already played is faded.

Signal means "you are here" (the list marker, the current key on the wheel) or "look at this" (errors, not saved). Cue marks use Serato's own cue colours, so they match the controller. Artwork is the only place many colours sit together.

## Type
One font: Atkinson Hyperlegible Next, self-hosted. Since Mesh 3.9 there is no monospace font. Labels, numbers and section heads use the same sans. Numbers use its fixed-width digits (`tnum`), so times, BPMs and indices still line up. Nothing is larger than 21 px. Section heads and column headers are small capitals with wide tracking, in Ink 2.

## Mark
The Mesh mark (rings near, dots far, bars tapering between them) sits at the top left of every page and above the name on the open screen. It is drawn in the current text colour, so it follows the theme. The app icon is the same drawing on a near-black tile.

## Icons
Each one was asked for by name. Play/pause is the only icon in the transport. Previous and reset arrows sit above the song on Djay. One long arrow joins the two songs on Transition. Stars are the rating input. A folder icon sits on the open button, which is also underlined. Fire (hot) and snowflake (cold start) sit in a 14 px column before the artwork. Everything else is a word.

## Layout
Djay, Transition and Rate are one page each, in two columns from the same left edge. The left column stays in view while the right one scrolls. Below 1100 px they stack.

## Motion
Views fade up 6 px, 90 ms apart, 360 ms each. Hover changes colour only. `prefers-reduced-motion` turns it all off.
