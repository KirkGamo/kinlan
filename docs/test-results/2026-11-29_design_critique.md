# Design critique: before and after (#96)

Technical plan §9, design quality row: `/impeccable critique` scores before and after polishing,
with no critical findings at submission. Scored on Nielsen's ten heuristics (0 to 4 each) on
the three screens named in issue #96. It's a native Android app, so the review is by inspection
(source, DESIGN.md, captures from the Infinix and the web build); the automated detector only
reads web markup.

| Screen | Before (Nov 29, baseline) | After (Nov 29, fixes, harden and polish) |
|---|---:|---:|
| Overview | 27/40, Acceptable | **29/40, Good** |
| Device detail | 26/40, Acceptable | **30/40, Good** |
| Diagnose | 33/40, Good | **34/40, Good** |
| P0 / P1 findings | 0 / 1 | **0 / 0** |

**Baseline P1:** the Overview said "Healthy · All good · Nothing needs attention" above a 20/100
F grade and 36 devices to review. **Baseline P2s:** DNS and Web lights unlit until a diagnose;
"Shared" pre-selected for every new device; the device sheet didn't say whether a device was
online; the sheet showed everything at once. All fixed (#131 to #136).

---

After-scores for issue #96, Nov 29, 2026, after the critique fixes (#131, #132–#134, #135–#136), the harden pass (#138, #139) and polish (#140). Evidence: captures from the Infinix (development build, dark, font 1.0, and 1.3 during harden) of the Overview top to bottom on Home, a new device's sheet, and Diagnose after a run; the web build at 375 px against a local API with 200 devices.

## Design Health Score

| # | Heuristic | Overview (was) | Device detail (was) | Diagnose (was) |
|---|---|---|---|---|
| 1 | Visibility of system status | 4 (2): verdict, grade and five live lights agree | 4 (3): Online and "Last seen Now" beside "New" | 4 (4) |
| 2 | Match system / real world | 3 (3) | 3 (3) | 4 (4) |
| 3 | User control and freedom | 3 (3) | 3 (3) | 3 (3) |
| 4 | Consistency and standards | 3 (3) | 3 (3) | 4 (3): the header names the site instead of repeating the verdict |
| 5 | Error prevention | 3 (3) | 3 (2): no owner chosen for anyone | 3 (3) |
| 6 | Recognition rather than recall | 3 (3) | 3 (2): folds show their current value | 4 (4) |
| 7 | Flexibility and efficiency | 2 (2) | 3 (3) | 2 (2) |
| 8 | Aesthetic and minimalist design | 3 (3) | 3 (2): rare sections folded | 3 (3) |
| 9 | Error recovery | 3 (3) | 3 (3) | 4 (4) |
| 10 | Help and documentation | 2 (2) | 2 (2) | 3 (3): a viewer is told who can run it |
| | **Total** | **29/40 Good (27)** | **30/40 Good (26)** | **34/40 Good (33)** |

## Design Specificity Verdict

Still authored, and now more honest: the five lights are all live (DNS and Web from the agent's 5-minute checks), and the verdict card speaks for both "right now" and "today". The perforation reads the same on the web as on Android.

**Deterministic scan:** not applicable (native platform).

## What changed since the baseline

- P1 fixed: the verdict no longer says "All good" above an F grade ("Working now", "Grade F today", today's reasons).
- P2 fixed: DNS and Web lights are live; "Shared" is no longer pre-selected; the sheet shows Online or Offline; "Open ports" and "Name and type" fold.
- Found in harden and fixed: the grade counted the agent going quiet as internet outages (14 became 2 on Home), long names overflowed the header and sheet titles, light names were cut on narrow phones, device rows hid the IP at large text, the sheet's buttons wrapped at large text, the web perforation covered the whole card, and a double full stop.

## Remaining Priority Issues

- **[P2] Reviewing many new devices is one at a time.** 37 devices to review on Home: each needs its own sheet. A multi-select "Mark these as trusted" or "These are Shared" in Devices would cut the evening job to a minute. Command: `/impeccable shape`.
- **[P2] The Diagnose button covers content at rest.** It sits over the lower right of whatever is behind it (the health card at one scroll position); the page scrolls past it, but on a short screen it hides text. Shrinking it to an icon-only button while scrolling, or extending the bottom padding, would fix it. Command: `/impeccable layout`.
- **[P3] The web can't shrink-to-fit**, so "PROVID…" remains on the web build at phone widths. Command: `/impeccable adapt`.

## Persona Red Flags

**Jordan (first-time viewer):** now reads one consistent story; still sees 37 "New" devices and can't act on them (as intended for a viewer).

**The caretaker:** clearer per device, still slow across many.

## Minor Observations

- A scroll jump after the first Diagnose run (seen once on Nov 29) wasn't reproduced in later runs.
- On the web, `react-native-svg` logs responder-prop warnings in development; no effect in the exported app.
