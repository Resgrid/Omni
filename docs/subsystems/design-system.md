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
- The page colour is `bg-background-50`. React Navigation's own theme is built from the tokens (`NAVIGATION_THEMES` in `RootProviders`) with that background, so a sliding screen and a screen that returns a bare `ZeroState` have it too.
- A form page with something typed in it asks before it is left: `useUnsavedChanges(isDirty)` (`@resgrid/features/auth-ui/hooks`), render its `dialog`, call `release()` once saved. Leave pages with `goBackOr`, never `router.back()`: in the tab shells the router's own `usePreventRemove` never fires.
- A link an app has no page for opens `NotFoundScreen` (`variants/<v>/app/+not-found.tsx`, which `variant-uniformity.test.ts` requires of every app); the router's own sitemap is off.
- A search box is `SearchInput` (magnifier, clear button, named by its placeholder); a design rule test refuses a bare `InputField` for one.
- Text boxes come from `Input` / `Textarea`, never React Native's `TextInput`: Android ignores the padding Tailwind compiles for a text field (`paddingInline`), and the primitive names it in a way Android reads. An `InputSlot` with an `onPress` is a button to a screen reader; one without is decoration.
- Text in a department's own colour (a status, a priority, a staffing level) goes through `readableOnSurface(color, useResolvedColorScheme())`; the raw colour is only for fills, dots and edges.
- Text follows the device's text size, HTML from the server included; only the app bar title and the tab labels are capped.
- Lists, module homes and settings are cards (`background-0`) on the page colour. A detail or form page may be one flat `background-0` sheet instead; an inset row on it is `background-50`.
- A solid button's text and icons are `typography-0` for every action, secondary included (at least 4.5:1 in both modes).
- Department and server colours (status, staffing, priority, note colours) drawn as text, dots or borders go through `useReadableColor()` (`text()` for 4.5:1, `mark()` for 3:1); content drawn on such a colour uses `contentOnFill()`.
- Categorical colours that mean the same in both modes (stats tiles, PTT state, call priority fills, type chips) are fixed hex or Tailwind palette classes with a `dark:` pair, as Dispatch draws them.
- A `Pressable` that is not interactive is drawn at 40% opacity; render a `View` for a tile or row that has no action.
- Muted text is `typography-500` or darker; `-300` and `-400` are under 4.5:1 and a design rule test refuses them on text. A count badge takes its fill and text from `countBadgeColors()`.
- A page below a menu entry always has Back in the app bar, also when it was opened by a link or a notification: with no history it goes to its menu entry (`findParentPath`), else home.
- A span of time is `formatSpan()` / `formatMinutesSpan()` (`@resgrid/core`): `45 min`, `3 h 5 min`, `16 d 2 h`, never thousands of minutes.
- The app bar already names the page: a module home does not repeat the name as a heading.
- A record that cannot be opened is a `ZeroState isError` with Retry, never a bare line of text.
- A long form that refuses to save scrolls to what has to be fixed (`useSectionScroll` with `firstErrorSection` in the call form; the recurring call form scrolls to its error list), as the save button is several screens below it.
- Controls over the bottom right of a map sit `ABOVE_ATTRIBUTION`: the map data credit must stay readable.
- Text beside an icon in a control that a row sizes to its content (`DateTimeField` between two arrows) needs `flexBasis: 'auto'`. With `flex-1` it has no width of its own there and vanishes on iOS and Android, though the web shows it.
- A row that wraps when its main part gets too narrow gives that part `flexBasis`, `flexGrow: 1`, `flexShrink: 0` and `maxWidth: '100%'`. Yoga ignores the basis of a row's only child that both grows and shrinks, so with a shrink the row wraps on the web and never on iOS or Android.
- Status times are shown in the department's time zone, for units and people alike: `formatUtcInDepartmentTime(…Utc, useDepartmentTimeZone())`. Core sends the zone as a Windows id; `WINDOWS_TO_IANA` (`@resgrid/core/utils/dates`) lists every one a department can pick, and an unlisted id would silently fall back to the device's zone.
- A calendar field (`DateTimeField` in date mode) is given `timeZone={useDepartmentTimeZone()}`: the zone decides which day is ringed as today, picked by Today and opened on when empty. The device's day can be the department's yesterday. `design-rules.test.ts` fails on a field without it.
- A sheet or picker belongs to its screen: `NativeModal` and the gluestack `Modal`/`Select` show only while that screen is in front (`useIsScreenInFront`), so a page opened by a link or a tapped notification is never behind the sheet of the page before, and going back shows the sheet as it was left. A pop-up outside the navigator (the shell's alerts) is not affected. `app-shell/src/shell/__tests__/modal-screen-in-front.test.tsx` keeps it.
- The Unit console (`/console`) in one column shows the status buttons right under the current status, above the roles, the call and the shortcuts.

## Touch and motion

- **Pressed state.** The `Pressable` primitive fades to 70% while it is pressed, when it has an `onPress` or `onLongPress` and is not disabled; nothing to add per screen. A React Native `Pressable` with plain styles uses `style={withPressedStyle(styles.x)}`, one with class names `active:opacity-70`. Backdrops stay still.
- **Touch targets** are 44 by 44 without changing what is drawn: `touchHitSlop(height, width?)` for a control of a known size, `CHIP_HIT_SLOP` for a chip row, `chipHitSlop(gap)` when wrapped rows are closer than 8, so one row never covers the next. All of them are nothing on the web, which has a precise pointer.
- **Reduced motion.** Reanimated follows the system setting itself; React Native's `Animated` does not, so a loop or slide built with it asks `useReduceMotion()` (`isReduceMotionEnabled()` outside a render) and shows its end state. A fade may stay. `global.web.css` does the same for CSS animations.
- **Bottom sheets** (`CustomBottomSheet`) close from the backdrop, a drag or flick down on the handle, Android's back, VoiceOver's escape gesture, and the handle itself, which a screen reader or keyboard reads as Close. All of them call `onClose`; a sheet that must stay for now passes one that does nothing and springs back. Only the handle drags, so content scrolls as usual. A sheet is at most 640 wide, centred.
- **Native modals take turns on iOS** (`NativeModal`, so every sheet, drawer and dialog, and gluestack's `Modal`/`Select` in their own window): iOS drops a modal opened while another is still up, even one closing, and the screen then takes no more touches. `native-modal/window-turn.ts` holds the next one until the one before has gone, so closing a menu and asking a question in the same press needs no timer. A dialog over a sheet that stays open goes inside that sheet; beside it, it waits for the sheet to close. The same goes for a sheet the shell mounts, opened from the side menu's drawer: the button closes the menu (`onNavigate`) as it opens the sheet.
- **App-wide pop-ups** (identity check, foreground push, dispatcher offer, station call alert, route conflict) belong to no screen and come up at any moment, so they pass `aboveEverything` to `NativeModal` or `Modal`. On iOS that draws them over the whole window (`native-modal/top-window.tsx`), above any open sheet and unaffected when it closes; Android and the web already put the newest on top. What iOS itself presents, such as the sign-in browser, opens *below* them, so a pop-up that starts one hides meanwhile (`useIsSystemCeremonyRunning`). A new one is added to `features/src/__tests__/app-wide-popups.test.ts`.
- **Toasts** are at most 560 wide, centred inside the safe area, and read out once, title and message together.
- **Screen readers.** Every `Switch` has an `accessibilityLabel` (the text beside it is not tied to it). Buttons of a row sit beside the row's own `Pressable`, not inside it: VoiceOver reads a pressable as one element.

`packages/features/src/__tests__/design-rules.test.ts` checks the colour, chip, switch and spinner rules in `features`, `navigation` and `app-shell`; an exception is listed there with its reason.

## Dispatch's surfaces

- **App bar** (`@resgrid/app-shell` `ShellHeader`): `background-50` with body text, a hairline and a soft shadow; screen actions on the right (the Dispatch console puts "Available only" / "Single list" there, icon-only on phones). There is one header: a screen's `ScreenHeader` always titles the bar, and gives it its back where the bar has nothing to go back to (a link or a notification opened the app on it).
- **Tab bar height:** bottom tab navigators take `useTabBarSafeAreaInsets()`: on iOS the bar clears the home indicator (at most 22 pt) instead of padding the whole 34 pt inset; Android pads its whole navigation bar.
- **Tab bar:** a nav entry whose label is too long for a tab has a `tabLabelKey` (`tabs.weather_alerts`); the menu, the header and screen readers keep the full label.
- **Empty states** (`ZeroState`): a heading that says what is missing stands alone; a description is only for something it adds.
- **Sidebar:** the canvas, with the active entry washed in primary.
- **Panels** (`PanelFrame` in the console): `background-0` with an `outline-200` border; header on `background-50` with the panel's colour icon, a `typography-800` title and an indigo count pill.
- **Rows** (units, personnel, notes): `background-50` cards with an `outline-200` border, indigo when selected; status as a dot and its name in the readable department colour.
