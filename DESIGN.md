---
name: KinLAN
description: Your people, your network. A calm, iPhone-feel network monitor whose first read is five status lights, in light and dark.
appearance: light and dark, following the phone (userInterfaceStyle automatic; the web follows prefers-color-scheme)
colors:
  light:
    grouped-background: "#F2F2F7"
    secondary-grouped-background: "#FFFFFF"
    tertiary-grouped-background: "#F2F2F7"
    system-background: "#FFFFFF"
    separator: "rgba(60, 60, 67, 0.29)"
    opaque-separator: "#C6C6C8"
    label: "#000000"
    secondary-label: "#6C6C70"
    tertiary-label: "#AEAEB2"
    fill: "rgba(120, 120, 128, 0.2)"
    tertiary-fill: "rgba(118, 118, 128, 0.12)"
    highlight: "#D1D1D6"
    signal-yellow: "#FFD60A"
    on-yellow: "#000000"
    tint: "#8A5C00"
    accent: "#FFD60A"
    accent-fill: "#FFD60A"
    accent-ink: "#000000"
    status-green: "#1F7A35"
    status-orange: "#A84300"
    status-red: "#C70012"
    on-red: "#FFFFFF"
    unlit: "#E5E5EA"
    unlit-ring: "#8E8E93"
    bar: "rgba(249, 249, 249, 0.94)"
    scrim: "rgba(0, 0, 0, 0.35)"
  dark:
    grouped-background: "#000000"
    secondary-grouped-background: "#1C1C1E"
    tertiary-grouped-background: "#2C2C2E"
    system-background: "#000000"
    separator: "rgba(84, 84, 88, 0.65)"
    opaque-separator: "#38383A"
    label: "#FFFFFF"
    secondary-label: "#A1A1A8"
    tertiary-label: "#636366"
    fill: "rgba(120, 120, 128, 0.36)"
    tertiary-fill: "rgba(118, 118, 128, 0.24)"
    highlight: "#3A3A3C"
    signal-yellow: "#FFD60A"
    on-yellow: "#000000"
    tint: "#FFD60A"
    accent: "#FFD60A"
    accent-fill: "rgba(255, 214, 10, 0.16)"
    accent-ink: "#FFD60A"
    status-green: "#30D158"
    status-orange: "#FF9F0A"
    status-red: "#FF6961"
    on-red: "#000000"
    unlit: "#2C2C2E"
    unlit-ring: "#757579"
    bar: "rgba(22, 22, 23, 0.94)"
    scrim: "rgba(0, 0, 0, 0.6)"
typography:
  fontFamily: "Inter, system-ui, sans-serif"
  largeTitle: { size: 34, lineHeight: 41, weight: 700 }
  title1: { size: 28, lineHeight: 34, weight: 700 }
  title2: { size: 22, lineHeight: 28, weight: 700 }
  title3: { size: 20, lineHeight: 25, weight: 600 }
  headline: { size: 17, lineHeight: 22, weight: 600 }
  body: { size: 17, lineHeight: 22, weight: 400 }
  callout: { size: 16, lineHeight: 21, weight: 400 }
  subheadline: { size: 15, lineHeight: 20, weight: 400 }
  footnote: { size: 13, lineHeight: 18, weight: 400 }
  caption1: { size: 12, lineHeight: 16, weight: 400 }
  caption2: { size: 11, lineHeight: 13, weight: 500 }
rounded:
  group: 10
  card: 12
  button: 12
  sheet: 12
  field: 10
  tile: 7
  pill: 999
spacing:
  grid: 4
  gutter: 16
  card: 16
  section: 32
---

# Design System: KinLAN

Rewritten for the redesign (Nov 30, 2026; plan: `docs/design/ios-redesign-plan.md`). The tokens above mirror `mobile/src/theme/` (`colors.ts`, `typography.ts`, `layout.ts`); when the two disagree, the code is the bug and this file is the intent. Product truth lives in `PRODUCT.md`, screen behaviour in `docs/design/briefs.md`, the brand layer in `docs/design/brand.md`.

**Platform:** Android is the primary product and the web build is second. iOS is not a target. This is an iPhone *feel* on Android: iOS structure, type and materials, while Android behaviour (system Back, the predictive back gesture, Material switches) stays.

## Overview

**Creative North Star: "iOS feel, KinLAN identity"**

KinLAN reads like one of Apple's own monitoring apps (Home, Weather, Fitness): calm grouped surfaces, one big readable state per screen, and depth from material rather than borders. What makes it KinLAN is small and precise: the five status lights, signal yellow for the brand and for selection, and plain words that name the person or the place.

The app follows the phone's appearance. Light is iOS's grey grouped background with white cards; dark is true black with graphite cards. Everything is defined as a semantic pair, so a screen never chooses a colour for one appearance only.

**Key characteristics:**
- The five-light strip (Agent PC, Router, Internet, DNS, Web) is the first read on Overview and Diagnose, and their ignite is the one signature motion.
- Inset grouped lists with hairline separators, and a few hero cards (the verdict, the lights, the chart).
- Large titles that collapse into a centred small title under a translucent bar; a floating, translucent capsule tab bar.
- Signal yellow for brand and selection only. Every status is a colour plus a glyph plus a word.
- Inter at the iOS text-style sizes, tabular figures for every number.
- Springs without bounce; Reduce Motion turns movement into short fades.

## Colour

Tokens come in pairs (light / dark). Screens read the active pair with `useTheme()` or `makeStyles()` (see "Building screens"); nothing imports a fixed palette.

### Surfaces
- **Grouped background** (`groupedBackground`, #F2F2F7 / #000000): every screen's ground.
- **Secondary grouped background** (`secondaryGroupedBackground`, #FFFFFF / #1C1C1E): cards, inset groups, sheets.
- **Tertiary** (`tertiaryGroupedBackground`, #F2F2F7 / #2C2C2E): a surface inside a card.
- **System background** (`systemBackground`, #FFFFFF / #000000): the splash only.
- **Fills** (`fill`, `secondaryFill`, `tertiaryFill`, `quaternaryFill`): translucent greys for controls on any surface: field and search backgrounds, the segmented track, chips, icon tiles, the sheet's close button. `raised` is the old name for `tertiaryFill`.
- **Highlight** (`highlight`, #D1D1D6 / #3A3A3C): a pressed row.
- **Separator** (`separator`, translucent) between rows; **opaque separator** where nothing may show through.
- **Bar** (`bar`): the solid fallback for the translucent material where blur isn't available.

### Text
- **Label** (`label`): primary text and icons.
- **Secondary label** (`secondaryLabel`, #6C6C70 / #A1A1A8): secondary lines, section headers and footers. It's darker than iOS's own in light, so it passes 4.5:1 on both grounds.
- **Tertiary label** (`tertiaryLabel`): chevrons, the grabber, disabled text. Never sentences.

### Brand
- **Signal yellow** (`yellow`, #FFD60A in both): the brand and selection. Its fills carry black (`onYellow`) on them: the filled button, the selected chip, the switch track, your own avatar, the mark.
**Yellow shapes, dark text.** In light, KinLAN's yellow stays bright for shapes and fills; text and glyphs on or beside them are black; amber is kept only for small text links. Dark mode draws all three in yellow.
- **Accent** (`accent`, #FFD60A in both): shapes and lines: the health gauge arc, the chart's internet line, its fade, cursor dot and legend stroke, the selected map ring and a measuring or selected map link, the pairing countdown ring, the selected outline chip's ring, the loader's dots and the wordmark's "LAN".
- **Accent fill** (`accentFill`, solid yellow in light, `tints.yellow` in dark): the active tab's pill.
- **Accent ink** (`accentInk`, black in light, yellow in dark): text and glyphs on a yellow or yellow-tinted fill (the active tab's icon and label, the tinted button's label and glyph, the Diagnose glyph, the selected outline chip's label), and accent glyphs on plain surfaces that must meet 3:1: list checkmarks, disclosure chevrons, row tile glyphs, action and tip icons, an online device's icon and the iOS pull-to-refresh spinner. Black is 14.9:1 on yellow and over 16:1 on the tinted fill; bright yellow on the pale tinted fill or on white is about 1.4:1, so it is never used for a glyph there.
- **Tint** (`tint`, amber #8A5C00 in light, yellow in dark): small coloured text links on light surfaces only: "See history", "Select", "Select all", "Acknowledge all", "Unmute", "Pair the agent", plain buttons, tinted list rows (and the glyph inside such a link), the focused field label and caret, the navigation theme's `primary`. `Text color="yellow"` draws in `tint` automatically. Amber is 5.8:1 on white and 5.2:1 on #F2F2F7.
- **Exemptions from 3:1** (bright yellow on white or #F2F2F7 is about 1.4:1): each of these says the same thing in text or another cue, so the yellow is a reinforcement, not the only carrier: the gauge arc (the score and grade are text), the chart's internet line (its legend word, line style against the dashed router line, and the readout below), the selected map ring and link (the peek card names the device; a measuring link also runs its dashes under a "measuring…" label), the countdown ring (the time is in its middle), the selected outline chip (bold label, the grey fill drops away, `selected` state), the active tab pill (filled icon, black semibold label, `selected` state), the loader (its screen-reader label and the slow hint) and the wordmark (a logotype).

### Status
iOS system green, orange and red, in variants that pass 4.5:1 as text on every surface (light: #1F7A35, #A84300, #C70012; dark: #30D158, #FF9F0A, #FF6961, iOS's accessible dark red). Chips put the colour on a tinted fill (`tints.green` and so on). Text on a red fill is `onRed` (white in light, black in dark). Lit lamps have a glow ring (`glows`); unlit lamps are `unlit` with an `unlitRing` rim.

### Named rules
**The Yellow Is Not a Status Rule.** Yellow never means good, warning or "selected device is healthy". Status keeps its own colours.

**The Stale Never Green Rule.** When the agent is offline (data older than 2 minutes), every light goes unlit, online counts are hidden and the verdict says "Agent offline". Old data is never shown in green; a stale chip is `neutral`.

**The Lights-Only Glow Rule.** Only status lights glow. No other surface gets a glow, gradient border or coloured shadow.

## Typography

**Inter** (the closest open SF-like sans), in four weights (400, 500, 600, 700), embedded on Android by the expo-font config plugin and loaded at runtime on the web. Sizes are sp, so they follow the phone's text size; spacing stays in dp. Larger styles track slightly tighter, because Inter runs a little wider than SF.

| Role | Size / line | Weight | Used for |
|---|---|---|---|
| `largeTitle` | 34/41 | 700 | tab-screen titles, the health score (`display`) |
| `title1` | 28/34 | 700 | the one headline per screen: verdict, root cause, empty states |
| `title2` | 22/28 | 700 | sheet and pushed-screen titles (`titleLarge`) |
| `title3` | 20/25 | 600 | sub-headings inside a card |
| `headline` | 17/22 | 600 | row titles (`title`), buttons (`label`), the nav-bar title |
| `body` | 17/22 | 400 | sentences, grouped-row titles |
| `callout` | 16/21 | 400 | supporting sentences |
| `subheadline` | 15/20 | 400 | row subtitles, chips |
| `footnote` | 13/18 | 400 | section headers and footers (`silk`), secondary lines (`bodySmall`) |
| `caption1` | 12/16 | 400 | captions; semibold for status chips (`labelSmall`) |
| `caption2` | 11/13 | 500 | tab-bar labels, badges |

The names in brackets are the older roles; they still work and map onto these. New code uses the iOS names. The uppercase silkscreen label is retired: section headers are footnote in the secondary colour.

**The One Headline Rule.** One `title1` per screen. On Overview it's the verdict.

**The Tabular Numbers Rule.** Every changing number (latency, counts, times, the score, the pairing code) uses tabular figures (`<Text tabular>`). Latency shows no decimals at or above 10 ms and one decimal below.

## Icons

One SF-style set drawn for KinLAN (`mobile/src/components/ui/icons.tsx`): 24-unit grid, 1.5 outline stroke with round caps and joins, filled variants where a selected state needs one (the tab bar). `shield` marks the Security Checkup, `copy` copies a value and `info` (a circled "i") opens an explainer. Use `<Icon name="…" color={…} />`, or `<IconGlyph>` inside an existing `<Svg>` (the map). Device types map to glyphs through `DEVICE_ICONS` in `features/devices/icons.tsx`. Small icons (chips, buttons) take a heavier `weight` (2 to 2.6) so they read at 13 to 20 pt. Apple's SF Symbols can't ship on Android or the web (licence), so new glyphs are drawn in the same style and added to the set, never imported.

## Layout

A single column on a 4-dp grid, 16 dp from the edges. Inset grouped sections sit 16 dp in, with their header 16 dp further in (matching the row text). Touch targets are 44 pt minimum, raised to 48 dp on Android (`touch.min`); controls that draw smaller (the 32-pt segmented track, 34-pt chips) reach it with hit slop.

**The tab shell.** Each tab screen is a `LargeTitleScreen` (`Screen` is the same thing under its old name): the grouped background, a 44-pt nav bar under the status bar, then the large title, then content. As the page scrolls, the large title moves away under the bar, the bar's translucent material fades in with a hairline, and a centred small title (headline) fades in. Right-side actions stay in the nav bar. Pull to refresh starts under the bar. The tab bar floats over the bottom as a capsule; the shell pads content by its whole footprint (capsule, gap and safe area, `TabBarInsetContext`), so content scrolls under it and the last rows clear it. A floating action button sits 16 dp above it.

**Pushed screens** (Diagnose, Connection, Report, Security Checkup, onboarding, sign-in) keep the native stack header with system Back, themed to the grouped background.

**Security Checkup** (`app/checkup.tsx`, opened from Overview's "Security Checkup · X of Y done" row; the tab bar stays at four tabs): a checklist of fixes for one site. It leads with its own large title under an empty nav bar, then the progress line and the filled "Check again" (owners and admins; disabled with "The agent PC is offline" when stale). Items sit in two grouped sections, "Needs attention" and "Done", each row with a status chip: Done (green check), To do (orange dot), Not checked and Agent offline (grey minus, for stale items). Until an item is done its title says the fix ("Turn off UPnP"); once done it states the result ("UPnP is off"). A row opens a sheet with one plain sentence on what it means, numbered steps, and a tip for the router's maker (TP-Link, Huawei, ZTE, FiberHome) when its MAC names one; manual items have "Mark as done" / "Not done yet". Viewers read the same rows without the controls. Only what the agent confirms counts in the health grade; ticks only show progress.

**Guided block** (`features/checkup/block-sheet.tsx`): from the device sheet ("Block this device", owners and admins, on reported or untrusted devices) or a reported device's Checkup row. Steps for the router's block list, the hardware address with Copy, the maker tip, then "I've blocked it". Its state is a chip: Blocking… (orange dot), Blocked, confirmed (green check), Still on the network (red triangle, with "Try the steps again"), plus Undo. Any member can tap "I don't recognise this" (a plain button) on a device that isn't trusted; it then shows "Reported by {name}".

The light strip is a fixed five-column instrument whatever the width. The web build uses the same layout at phone width (forms cap at 480, sheets at 560).

## Materials and depth

Depth comes from tone and material, not borders or shadows; the few exceptions are listed here.
- **Material (blur):** only on the tab bar, nav bars and sheet heads (`BlurBar`). Web uses a real `backdrop-filter` blur. Android has no real blur, so every bar there (nav bars, the tab bar, sheet heads) is the opaque `systemBackground` solid with its hairline: no content shows through, and labels stay readable over anything.
- **Surfaces** stack ground → card → fill. A pressed row turns `highlight`.
- **Shadows:** the segmented control's thumb (as on iOS), the Diagnose floating button, and the floating tab bar: one soft shadow (4-pt y offset, 14-pt blur, black at 12 % in light, 50 % in dark so it reads on black; `boxShadow`, which Android draws natively). The full-screen map's floating device nodes each sit over a small flat ellipse (black at 12 % in light, 50 % in dark), since they float too. Nothing else floats, so nothing else casts one. The lit-light glow is the only coloured halo. Sheets sit over a scrim and cast none.
- **Retired:** the perforated texture. It's gone from the verdict card and the splash.

## Components

All in `mobile/src/components/ui/`, exported from its `index.ts`.

### Buttons (`Button`)
50 pt tall (48 dp minimum on Android), 12-pt continuous corners: never pills. Headline type.
- **filled:** yellow with a black label. The one primary action per view.
- **tinted:** a yellow-tinted fill with `accentInk` text and glyph (black in light). Secondary actions (Try again, Review, Add a site).
- **plain:** `tint` text only.
- **destructive:** red text on a faint red fill. Remove from this Circle, Leave, Delete account.
- Old names map: `primary` → filled, `ghost` → tinted, `danger` → destructive.
- Pressed: 70% opacity. Loading: the five-dot loader in the label's colour. Disabled: 40%.

### Grouped sections and rows (`GroupedSection`, `Row`)
- **Section:** an optional header (footnote, secondary label), rows on `secondaryGroupedBackground` with 10-pt corners, an optional footer note.
- **Row:** an optional 29-pt icon tile (7-pt corners; a coloured tile with a white glyph, or a tinted glyph on a grey fill), a body title, an optional footnote subtitle, an optional value (secondary label), anything on the right (`end`: a chip, a switch), and a chevron when it opens something. Destructive rows are red with no chevron. Pressed: `highlight`. The hairline separator is inset to the text, never under the tile.

### Cards (`Card`)
12-pt continuous corners on `secondaryGroupedBackground`, 16 dp inside, no shadow, no border. For hero content only (verdict, lights, chart); lists go in grouped sections.

### Section headers (`SectionLabel`)
Footnote in the secondary colour, 16 dp in. `end` sits on the right; `endLink` tints it as the visible cue that the header opens something.

### Status chips (`StatusChip`)
A pill with a glyph and a word in caption semibold on a tinted fill: checkmark + green (Healthy, Online, Trusted), dot + orange (New, Slow, Degraded), warning triangle + red (Down, Failing), minus + secondary on a grey fill (Offline, Not paired, Not checked, and anything stale). Never colour alone, never a text glyph.

### Segmented control (`SegmentedControl`, old name `Segmented`)
A 32-pt grey track with a raised thumb that springs to the selected segment (a fade under Reduce Motion); footnote labels, semibold when selected; dividers between unselected segments. List / Map, 1h / 24h / 7d / 30d.

### Chips (`Chips`)
34-pt pills in a horizontal scroll. fill: grey, the selected one yellow with black text. filter: the selected one inverted (label colour fill). outline: the selected one ringed in `accent` with an `accentInk` label.

### Search field (`SearchField`)
A grey rounded field (10-pt corners) with a magnifier, body text and a clear button once there's text. Goes under the large title.

### Fields (`FieldGroup`, `Field`)
iOS inset grouped rows (`components/ui/field.tsx`), the only text-entry primitive besides `SearchField`.
- **Group:** rows on `secondaryGroupedBackground` with 10-pt corners, hairline separators inset to the text, an optional footer note. On a card or sheet pass `surface="card"` (`tertiaryGroupedBackground`). A `Field` outside a group draws as a one-row group.
- **Row:** at least 52 pt; a footnote label above a body (17) input with a real placeholder in `tertiaryLabel` ("name@example.com", "At least 8 characters"). No box, ring or height change on focus: the label turns `tint` and the caret is `tint`.
- **Android / web chrome:** the input has a transparent background, no underline (`underlineColorAndroid="transparent"`), zero padding and `textAlignVertical: 'center'`; the web input has no outline. Fields with an `autoComplete` type stay autofillable (`importantForAutofill="yes"`); the others opt out.
- **Passwords:** an eye / eye-slash button on the input's line, centred on it, with a 44/48 target ("Show password" / "Hide password").
- **Errors:** the label turns red and a line with the alert glyph and the message appears in the row (`accessibilityRole="alert"`), never colour alone. A hint is a secondary footnote line, replaced by the error while one shows.
- **Keyboard:** in a group, `returnKeyType="next"` (the default when a row follows) moves focus to the next row; the last row uses "go" or "done" and its `onSubmitEditing` submits the form.

### Sheets (`Sheet`)
`secondaryGroupedBackground`, 12-pt top corners, a 36 x 5 grabber, over the scrim. The head: an optional 44-pt icon tile, the title2 heading with an optional meta line (a chip and a short fact), and a 30-pt round close button (44/48 hit area).
- **Detents:** pass `detents={['medium', 'large']}` to open at half height (50%) and drag up to nearly full (92%); springs carry it between detents, a flick moves it one step, and the body scrolls inside. Without `detents`, the sheet fits its content up to the large height.
- Closes with the close button, the scrim, Esc, system Back, or a drag down past 30% (a tick as it crosses) or a quick flick. Enters with a spring; Reduce Motion fades. With the keyboard up, the sheet rides on it.

### Info buttons and explainers (`InfoButton`, `ExplainSheet`)
Less text on screen, the full story one tap away.
- **InfoButton:** the `info` glyph (20 pt) in the secondary label colour in a 24-pt box with a 44/48 target (hitSlop). Screen-reader label "About {topic}". It sits beside a section header (`info` on `SectionLabel`, `InsetGroup`, the Settings `InsetGroup`, or `end` on the Devices `SectionHeader`) or at the end of a one-line caption.
- **ExplainSheet:** a `Sheet` with `detents={['medium', 'large']}`: an icon tile and title, ONE plain sentence (body), an optional short bullet list (callout, secondary) or small diagram, and an optional "Technical detail" fold in `tint`, closed at first.
- **The One-Line Caption Rule.** A card or section's subtitle or footer is one line, about 8 words at most (`numberOfLines={1}`): "Pinch to zoom · tap a person", "Checks nightly at 3:00". The full sentence moves into the InfoButton's sheet, and the caption's `accessibilityLabel` keeps the full text, so screen readers lose nothing.
- **Never behind "?":** safety warnings (losing the connection, a password for every device, the SmartScreen step), errors, stale and offline notes, and every status (colour + icon + word) stay on screen.
- The map's key folds behind a "Key" button; each item keeps its icon, colour and word when shown.

### Tab bar (`TabsShell`, `TabBar`)
One JS tabs navigator for Android and the web, drawn by the same component on both.
- **Shape:** a floating capsule 64 pt tall with fully round, continuous ends (radius 32), 16 pt from the left and right edges and 12 pt above the bottom safe-area inset (`size.tabBar`, `size.tabBarGap`).
- **Material:** `BlurBar` (a real blur on the web; an opaque `systemBackground` fill on Android), a hairline `separator` border all round, and the one soft shadow (see Materials and depth). Both appearances.
- **Tabs:** four destinations (Overview, Devices, Alerts, Settings), each an icon over a caption2 label. The active tab sits on a 52-pt pill in `accentFill` (solid yellow in light, a yellow tint in dark) with a filled icon and label in `accentInk` (black in light, yellow in dark), semibold; the others are outline icons in the secondary colour. The pill springs between tabs (`motion.spring.snappy`); under Reduce Motion it cross-fades. Targets are the full tab, at least 48 dp.
- **Badge:** Alerts carries a red count badge (99+ at most); its count is in the tab's screen-reader label.
- **Large text:** from a font scale of 1.3 the labels drop and the icons grow a little; screen-reader labels don't change.
- **Keyboard:** while the software keyboard is up (Android; the web has no keyboard events), the bar slides down and fades out, and can't be reached; it comes back when the keyboard closes. Reduce Motion: a fade only.
- **Behaviour:** tapping the current tab again scrolls its screen to the top; on Devices, once more at the top clears the filter and search. Changing tab ticks.

### The light strip (signature)
Five equal columns in a hero card: a 22-dp lamp (green, orange or red with its glow, or unlit with a rim), the layer name, and its value with tabular figures. On open and after a site switch the lights ignite left to right (110-ms stagger, each popping to 1.18). A failing light keeps a slow red breathing ring. Tapping a lamp opens its layer sheet. Keep the five names and their order.

### The network map (signature)
The router in the middle, the internet above, devices on a ring, the agent's PC at the bottom: circular nodes with a type glyph and a status ring, an orange badge and "New" for new devices. A provider outage breaks the internet link in red dashes. The selected node gets an `accent` ring. A one-line caption ("Pinch to zoom · tap a person") and an info button say it shows who shares the network, not wiring.

- **Full screen:** the card's Full screen button ("Show the map full screen") or a tap on empty map opens it edge to edge over the tab bar, keeping the card's zoom, focus, search and filter. It closes with its close button, a swipe down on the top bar, or Back, and the card's zoom starts over. Only this screen turns with the phone; the rest of the app stays portrait (the web follows the window).
- **Top bar and controls:** opaque `secondaryGroupedBackground` with a hairline, on every platform: close, the title, Fit to results (while searching or filtering) and Fit; then the search field, the All / New / Offline / Problems chips, and a chip row of people. Matches stay bright and the rest dims; nothing disappears. With no matches the map says "No devices match" with Clear.
- **Focus on a person:** an avatar or a people chip zooms to that cluster and dims the rest, with "Showing {name}'s devices" and a clear button under the chips. Again, or All, shows everyone.
- **Gestures:** pinch, pan with one finger at every zoom, double-tap on empty space to zoom, Fit. A tap on a node answers at once (no double-tap wait in full screen).
- **Peek card:** a tapped device slides up in a `secondaryGroupedBackground` panel over the bottom of the map (a fade under Reduce Motion): name, whose it is, status chip, last ping or "Not pinged lately", Ping (owners and admins, while the agent is online; otherwise disabled with the reason) and Open (the full sheet). The screen reader moves to it as it opens and back to the node as it closes. A tap on empty map or the close button dismisses it.
- **Live ping:** while a ping test runs, the device's link is an `accent` dashed line whose dashes run towards the device, labelled "measuring…" (still under Reduce Motion); then it takes its measured colour and shows the ms for 10 minutes.
- **Floating:** see Motion. Floating nodes cast the one soft shadow listed under Materials and depth.

### Devices: one device, older devices, Forget
- **One device, many addresses:** phones and many laptops use a private address that changes when they reconnect. KinLAN recognises them by their name: an unknown private address whose name matches a device that also uses a private address (and isn't in the same scan) is that device, keeping its name, owner and trust, with no "Someone new joined" alert. Earlier addresses are remembered, so one coming back maps to the same device. Generic names ("android", "iPhone", "esp-…") never match. The sheet says so in a note: "Uses a private address that changes; KinLAN recognises it by its name."
- **Older devices:** a device not seen for 30 days (7 for a private address) leaves the lists, the map and the counts. The lists end with a plain "Show N older devices" button that loads them under "Older devices", dimmed, their second line "Last seen {date}". Nothing is deleted by itself.
- **Forget this device:** owners and admins, at the end of the sheet, a destructive button that asks first inline: "KinLAN forgets {name} and its history. If it comes back it shows up as new."
- The People and Status lists are virtualized (`LargeTitleScreen`'s list mode), each group drawn cell by cell, so swipeable rows don't stop a fling on Android.

### Loader, avatars, splash
- **Loader:** five lights blinking in sequence, in `accent` (yellow in both), or in the button's label colour inside a button.
- **Avatars:** initials on a circle: yellow with black initials for you, a grey fill for everyone else. Never a status colour.
- **Splash:** the native splash is the mark on the system background (white / black). The app's splash takes over in place, ignites the five lamps, raises the wordmark and tagline, then fades once the first screen is drawn. Reduce Motion: lamps already lit, words fade in.

### Links, edits, Back
- Links land on the thing itself: "new devices to review" opens Devices filtered to Needs review; a device push opens its sheet; an outage push opens Overview on the failing light.
- Edits show at once and roll back with the error if the server refuses.
- Android's predictive back gesture stays on; Back closes an open sheet before it leaves a screen.

## Motion

Only transform and opacity animate.
- **Springs** (`motion.spring.standard`: damping 20, stiffness 220, about 0.35 s; `snappy` for small things): sheets, detents, the segmented thumb. Content never bounces.
- **Scroll-linked:** the collapsing title and the bar material follow the finger, so they need no Reduce Motion variant.
- **The ignite** of the five lights is the one signature moment; the splash repeats it once per cold start.
- **Reduce Motion:** every movement becomes a short fade (`motion.reducedFade`, 150 ms) and loops stop (the failing ring holds still).
- No decorative motion on data, with one exception.
- **The exception, the map's drift:** in the full-screen map only, each device node bobs 2–3 px over a 3–5 s period, with its own phase, and its link follows. It's allowed only because it gets out of the way: it freezes the moment a finger touches, pans, zooms or selects, while a peek card is open and as the focus or a filter changes, and resumes 3 s after the last interaction. It never runs in the map card, under Reduce Motion, or while the agent is offline (stale data stays still and grey). It runs on the UI thread from one frame clock and shared values, never React state per frame.

## Haptics

Haptics confirm what the user did; they never announce what the network did.
- **Tick:** a different tab, segment or chip; the pull-to-refresh release; a sheet drag crossing a detent or its close point; a grouped row press.
- **Toggle:** switches. **Confirm:** something the user started went well. **Reject:** it went badly, or a destructive step is one tap away.

**The Quiet Network Rule.** Polling, background refreshes, new alerts and push arrivals never vibrate the open app. Android uses the system's own patterns; Settings → Feel → Vibration turns them off. Web does nothing.

## Building screens (the pattern)

```tsx
import { makeStyles, space, useTheme } from '@/theme';

const useStyles = makeStyles(({ colors, tints }) => ({
  hero: { backgroundColor: colors.card, padding: space.card },
}));

export function Thing() {
  const styles = useStyles();          // both appearances are built once; this picks one
  const { colors } = useTheme();       // for props: SVG fills, RefreshControl, icons
  return <Icon name="globe" color={colors.tint} />;
}
```
- Never import a palette or write a hex value in a screen; add a token to `theme/colors.ts` (both appearances) instead.
- Colours that depend on state go in a function of the theme, not a module-level map (see `lampColors` in the light strip).
- Text goes through `<Text role color>`; pick the iOS role names.
- Lists are `GroupedSection` + `Row`; hero content is a `Card`; tab screens are `LargeTitleScreen`.
- Check every screen in light and dark, at the largest text size, and with Reduce Motion on.

## Do's and Don'ts

### Do
- **Do** lead every screen that shows a network with the five-light strip, and keep the five layer names and their order (Agent PC, Router, Internet, DNS, Web).
- **Do** pair every status with its colour, a glyph and a word.
- **Do** keep yellow to brand and selection: yellow shapes and fills with black text and glyphs on them; amber only for small text links in light.
- **Do** use inset grouped sections for lists and hairlines inset to the text.
- **Do** design the four states for every screen: loading (the five-dot loader or the unlit strip, plus the "Waking up KinLAN's server" hint), empty, error (Try again) and stale (unlit lights, last seen, hidden online counts).
- **Do** check both appearances and Reduce Motion before calling a screen done.
- **Do** keep captions to one line and put the rest behind an info button (the One-Line Caption Rule).

### Don't
- **Don't** use yellow for a status, or green, orange or red for decoration.
- **Don't** show green lights, "Online" counts or "All good" from data older than 2 minutes.
- **Don't** blur content, or put material anywhere but the tab bar, nav bars and sheets.
- **Don't** use pill buttons or drop shadows on cards; buttons have 12-pt corners and cards are flat.
- **Don't** use yellow text or yellow glyphs on a light surface, amber for shapes, or hard-code a colour for one appearance.
- **Don't** bring back the perforated texture or uppercase silkscreen labels.
- **Don't** fake iOS behaviour on Android: system Back and the predictive back gesture stay.
- **Don't** use avatars in status colours, or emoji and text glyphs as icons.
- **Don't** present the map as a wiring diagram.
- **Don't** say KinLAN blocks a device. KinLAN guides you to block a device on your router and confirms it's gone; it never blocks by itself.
- **Don't** write "family" in UI copy; groups are Circles.
