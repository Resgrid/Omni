# Design system

Owner decision 21 (plan §15, §7.9): all five apps use one design system, taken from the Dispatch app. There is no per-variant accent or theme file; an app differs only in what its screens show (its home and signature modules), never in how a shared surface looks.

## Tokens

`apps/omni/theme-tokens.css` (light `:root`, dark media query) and `theme-tokens.web.css` (the web `.dark` / `.light` classes) hold the colour ramps; `packages/ui/src/theme/tokens.ts` mirrors them for code that cannot use class names. The parity test in `packages/ui/src/theme/__tests__/theme.test.tsx` fails when the three drift, and checks that every dark ramp is the light one reversed.

| Token scale                                       | Palette                                    | Light / dark use                                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background`                                      | Tailwind gray                              | `-0` screens and panels (white / gray-900), `-50` raised rows, cards, panel and app-bar headers (gray-50 / gray-800), `-100` pressed surfaces and inputs          |
| `background-canvas`                               | Tailwind gray                              | The page behind panels and the app sidebar (gray-100 / gray-950)                                                                                                  |
| `outline`                                         | Tailwind gray                              | `-100` dividers inside lists, `-200` card and panel borders (gray-200 / gray-700), `-300` input borders                                                           |
| `typography`                                      | Tailwind gray                              | `-800` titles, `-900` body, `-600` labels, `-500` secondary text (gray-500 / gray-400), `-400` hints and times, `-0` text on a filled primary or semantic surface |
| `primary`                                         | Tailwind indigo                            | Selection, counts, active tabs and toggles, links, buttons (Dispatch's console accent)                                                                            |
| `secondary`                                       | Tailwind gray                              | Secondary buttons                                                                                                                                                 |
| `error`, `success`, `warning`, `info`, `tertiary` | gluestack (unchanged from the legacy apps) | Semantic states                                                                                                                                                   |

## Rules

- Use token classes (`bg-background-0`, `text-typography-500`, `border-outline-200`), not `isDark ? '#hex' : '#hex'`. Where a class cannot reach (icons, maps, SVG, navigation themes), use `useThemeColors()` (`colors.text`, `colors.textMuted`, `colors.token('typography-500')`, `colors.canvas`).
- A filled primary or semantic surface (`bg-primary-600`, `bg-success-600`) takes `text-typography-0` and icons in `colors.textInverse`, never hardcoded white: in dark mode those fills are the light end of the reversed ramp.
  `ButtonIcon`, `ButtonText` and `ButtonSpinner` already do this for every variant and action: pass a spinner no `color` (`buttonContentColor()` gives a raw icon in a button the same one).
- A panel, sheet or notice never sits on a fixed light colour (`#ffffff`, `#FEE2E2`): its text turns light in dark mode. Use `bg-background-0`, or `bg-background-error` / `-warning` / `-success` / `-info` with a `-300` border.
- Warning and info **text** is the `-700` tone (`-600` is under 4.5:1 on white). On their pastel backgrounds and in badges: warning `-800`, info and error `-700`, success `-600`. Icon greys are `colors.icon`, `colors.textMuted` or `colors.token('typography-500')`; accent icons are `colors.primaryStrong`.
- React Navigation's own theme is built from the tokens (`NAVIGATION_THEMES` in `RootProviders`), so the background behind a sliding screen is the app's.
- Department and server colours (status, staffing, priority, note colours) drawn as text, dots or borders go through `useReadableColor()` (`text()` for 4.5:1, `mark()` for 3:1); content drawn on such a colour uses `contentOnFill()`.
- Categorical colours that mean the same in both modes (stats tiles, PTT state, call priority fills, type chips) are fixed hex or Tailwind palette classes with a `dark:` pair, as Dispatch draws them.
- A `Pressable` that is not interactive is drawn at 40% opacity; render a `View` for a tile or row that has no action.

## Touch and motion

- **Pressed state.** The `Pressable` primitive fades to 70% while it is pressed, when it has an `onPress` or `onLongPress` and is not disabled; nothing to add per screen. A React Native `Pressable` with plain styles uses `style={withPressedStyle(styles.x)}`, one with class names `active:opacity-70`. Backdrops stay still.
- **Touch targets** are 44 by 44 without changing what is drawn: `touchHitSlop(height, width?)` for a control of a known size, `CHIP_HIT_SLOP` for a chip row, `chipHitSlop(gap)` when wrapped rows are closer than 8, so one row never covers the next. All of them are nothing on the web, which has a precise pointer.
- **Reduced motion.** Reanimated follows the system setting itself; React Native's `Animated` does not, so a loop or slide built with it asks `useReduceMotion()` (`isReduceMotionEnabled()` outside a render) and shows its end state. A fade may stay. `global.web.css` does the same for CSS animations.
- **Bottom sheets** (`CustomBottomSheet`) close from the backdrop, a drag or flick down on the handle, Android's back, VoiceOver's escape gesture, and the handle itself, which a screen reader or keyboard reads as Close. All of them call `onClose`; a sheet that must stay for now passes one that does nothing and springs back. Only the handle drags, so content scrolls as usual. A sheet is at most 640 wide, centred.
- **Toasts** are at most 560 wide, centred inside the safe area, and read out once, title and message together.
- **Screen readers.** Every `Switch` has an `accessibilityLabel` (the text beside it is not tied to it). Buttons of a row sit beside the row's own `Pressable`, not inside it: VoiceOver reads a pressable as one element.

`packages/features/src/__tests__/design-rules.test.ts` checks the colour, chip, switch and spinner rules in `features`, `navigation` and `app-shell`; an exception is listed there with its reason.

## Dispatch's surfaces

- **App bar** (`@resgrid/app-shell` `ShellHeader`): `background-50` with body text, a hairline and a soft shadow; screen actions on the right (the Dispatch console puts "Available only" / "Single list" there, icon-only on phones).
- **Sidebar:** the canvas, with the active entry washed in primary.
- **Panels** (`PanelFrame` in the console): `background-0` with an `outline-200` border; header on `background-50` with the panel's colour icon, a `typography-800` title and an indigo count pill.
- **Rows** (units, personnel, notes): `background-50` cards with an `outline-200` border, indigo when selected; status as a dot and its name in the readable department colour.
