# KinLAN redesign plan: a modern iPhone feel

Status: draft for approval (Nov 30, 2026). Nothing is built yet. On approval this becomes the
build brief, and the new DESIGN.md replaces "The Router at Night".

## 1. Job and audience

- **Who:**
  - The caretaker, who sets KinLAN up and fixes things.
  - Everyday Circle members, who check "is it OK?" and get alerts.
- **When:** often away from the network, on mobile data.
- **Mode:** Operate. Scanning a status, finding where a problem is, and acting all count for more
  than expression. The brand lives in precise details, not decoration.
- **Who sees it next:** SUS participants (5 non-experts), the demo video and the CCS 234 panel, all
  before or on Dec 8–10.

## 2. Outcome and proof

- **The five-second test:** a member opens the app and knows in five seconds whether the network is
  fine. If it isn't, they know where it breaks and what to do next.
- **The craft bar:** Apple's own monitoring-style apps, Home, Weather and Fitness. The quality to
  match is calm grouped surfaces, one big readable state per screen, and depth from material rather
  than borders.
- **No invented claims:** screenshots and the video show real data from the Home and Phone sites only.

## 3. Selected direction: "iOS feel, KinLAN identity"

The user pinned this direction (Nov 30). It replaces the Router-at-Night world rather than polishing it.

**Kept, because these are product truth:**
- the five status lights and their order;
- colour, icon and word together for every status;
- signal yellow as the brand and selection colour, never a status;
- the "stale is never green" rule;
- plain words first, numbers on tap;
- the five-light arc mark and the kin/LAN wordmark;
- haptics;
- Reduce Motion.

**Replaced:**

| Today (Router at Night) | iOS feel |
|---|---|
| Near-black only, dark-first | Light and dark, following the phone's setting; true-black dark, iOS system-grey grouped backgrounds |
| Manrope, heavy and tight | **Inter**, an SF-like sans, at iOS text-style sizes: Large Title 34, Title 2 22, Headline 17 semibold, Body 17, Subheadline 15, Footnote 13, Caption 12. Tabular figures stay |
| Material 3 navigation bar with a yellow pill | Translucent tab bar (blurred material, hairline top), filled icon and tint for the active tab |
| Plain top bar | **Large titles** that collapse into a centred small title on scroll, over a blurred bar |
| Cards on a ground | **Inset grouped lists** (10-pt corners, hairline separators inset to the text) and a few hero cards (verdict, lights, chart) |
| Custom sheet, 72% max | **Sheets with detents** (medium, then large), grabber, rounded top, card-stack scale on the screen behind |
| Pill buttons, yellow fill | Filled (tinted) buttons for the primary action, plain tinted text for secondary ones, red text for destructive ones |
| Silkscreen labels (uppercase, wide) | iOS section headers (footnote, secondary colour), and a footer note under a group |
| Perforated texture on verdict and splash | Retired. Depth comes from material and tone |
| Ignite / rise motion | **Spring** motion (Reanimated springs, about 0.35 s, no bounce on content), the lights' ignite kept as the one signature moment |
| Hand-drawn SVG icons | One SF-style outline/fill icon set, drawn as SVG at 1.5-pt stroke (SF Symbols themselves can't ship on Android or the web: Apple's licence) |

**Yellow in two themes:**
- **Dark:** yellow `#FFD60A`, iOS systemYellow dark.
- **Light:** yellow fails as text on white, so yellow only ever fills controls, with black labels. Tinted
  text and links use a darker amber `#8A5C00` (5.8:1 on white, 5.2:1 on the grouped grey).
- **Status colours:** iOS system green, orange and red, in their light and dark variants. Text that
  carries status always passes 4.5:1, and chips use tinted fills.

**What happens to each screen:**
- **Overview:**
  - A large-title site name with a site-switcher menu.
  - A **verdict hero**: one big sentence, the status chip, and when it was last checked.
  - The **five-light strip** as a hero card.
  - Connection and Health as two inset groups.
  - Diagnose as a tinted button in the nav bar, not a floating button.
- **Devices:**
  - A searchable list (iOS search field under the large title), with a segmented control for
    List / Map.
  - Rows show an icon tile, name, owner, and a status chip with a chevron.
  - Swipe actions for Trust and Ping.
  - The map keeps its look, but in the new tokens.
- **Device sheet:** at the medium detent, the name, status and Whose is this?; dragged up to large,
  the facts group, ping test and ports.
- **Diagnose:**
  - A modal sheet at the large detent.
  - The six checks as a grouped list with a live checkmark or cross per row.
  - The answer as the large title of the result.
- **History (site):** a segmented control for 1h / 24h / 7d / 30d, then the chart card, the
  lost-pings group and the outage log as a grouped list.
- **Alerts:** an inset grouped list by day, swipe to acknowledge with Undo, and the unread dot in yellow.
- **Settings:**
  - A pure iOS Settings layout: account header row, then the Circle, Members, Sites, Notifications
    and About groups.
  - Destructive rows in red text.
- **Auth and onboarding:**
  - A centred mark with a large title and grouped fields.
  - Pairing shows big tabular code digits in a card, the countdown as a ring, and the steps as a
    numbered grouped list.
- **Report:** a grouped list of ranges, then a primary "Make the PDF" button.
- **Splash:** the arc mark on the system background; the lights ignite, then fade.

## 4. Scope and boundaries

- **In scope:** every screen and sheet in `mobile/src/app` and `mobile/src/features`, on Android
  (the Infinix and the OPPO) and on the web.
- **Untouched:**
  - all copy and behaviour shipped in #150 and #152–#156;
  - data, API and query logic;
  - roles and permissions;
  - the agent and server.
- **Anti-goals:**
  - a stock app with no KinLAN in it: the lights and yellow must still say KinLAN;
  - iOS costume on Android behaviour: system Back and the predictive back gesture stay;
  - blur on everything: blur only on the tab bar, nav bars and sheets;
  - decorative motion on data.

## 5. States and ranges

- **States:**
  - Every screen keeps its four states: loading (the unlit strip or the five-dot loader, plus the
    "Waking up KinLAN's server" hint), empty, error (with Try again) and stale.
  - Each state is checked in light and dark, and at the phone's largest text size.
- **Data ranges:** 0 to 60 devices, 0 to 2 sites per Circle, 1 to 8 members, latency 1 to 2000 ms,
  names up to 40 characters.

## 6. Build order and who does it (agent orchestration)

| When | Step | How |
|---|---|---|
| Nov 30 | **Foundation PR**: semantic light/dark tokens (`colors.ts` becomes pairs, `useTheme()`), `userInterfaceStyle: automatic`, Inter fonts, the icon set, and the primitives: `LargeTitleScreen`, `BlurBar`, `TabBar`, `GroupedSection`/`Row`, `Sheet` with detents, `Button` variants, `SegmentedControl`, `SearchField`, `StatusChip`. Old primitives re-skinned, so every screen already renders in both themes. New DESIGN.md | One agent (serial: everything else depends on it). I review it in the browser in both themes before anything else starts |
| Dec 1 | **Four screen PRs in parallel**, each in its own worktree with its own files:<br>A. Overview, light strip, health card, site header<br>B. Devices, device sheet, map<br>C. Diagnose, history, report<br>D. Alerts, Settings, auth, onboarding, splash | Four agents, file ownership as in the last round so the branches merge cleanly |
| Dec 2 (morning) | **Integration review**:<br>– impeccable audit (native)<br>– both themes, largest text and Reduce Motion<br>– the Infinix (dev build) and the web<br>– fix round | Me, plus one fix agent per area if needed |
| Dec 2 (afternoon) | Rebuild the APK (`app-v1.1.0`) for the OPPO; deploy the web | Release workflow |
| Dec 2–3 | **SUS sessions** and **video recording** on the new UI | You |
| Dec 3 | **Re-shoot the screenshots**:<br>– refresh the app screenshots in the report and slides<br>– tag `v1.0.3`<br>– run `make_submission.ps1` | Me (figures, tag), you (zip) |
| Dec 4 | Submit | You |

**Fallback if Dec 1 slips:** ship the foundation, Overview, Devices and Diagnose on the new look.
Settings, auth and onboarding still render correctly on the re-skinned primitives, because the
foundation step makes the whole app follow the new tokens.

## 7. Constraints and decisions not to improvise

- **The platform is Android plus the web,** not iOS (PRODUCT.md), so this is an iPhone *feel* on
  Android:
  - Blur is `expo-blur`. On Android it's an experimental blur method, with a translucent solid
    fallback on low-end phones. The web uses `backdrop-filter`.
  - Native large titles are iOS-only, so the collapsing title is our own Reanimated header.
- **New dependencies** (local to `mobile/`, no global installs): `expo-blur` and
  `@expo-google-fonts/inter`. Manrope is removed.
- **Accessibility:**
  - 4.5:1 text and 3:1 icons, checked in both themes.
  - 44-pt minimum targets (iOS), raised to Android's 48 dp where they differ.
  - Text scales with the phone's setting; Reduce Motion turns springs into fades.
- **The written record has to change too:**
  - PRODUCT.md's brand commitment ("dark-first … yellow, orange and black", the perforated
    texture) becomes "light and dark, iOS-style, yellow accent".
  - The technical plan and the final report name React Native Paper / Material 3. The report's
    design section and its screenshots need a short update.
- **Open for you to decide:** none blocking. The reference apps (Home, Weather, Fitness) and Inter
  are my picks. Say if you want different ones.
