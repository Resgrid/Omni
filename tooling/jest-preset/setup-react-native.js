// Shared React Native test setup. Package-specific mocks belong next to their tests.
require('@testing-library/jest-dom');

// @resgrid/ui's bottom sheet is dragged with Gesture Handler, whose native module does not exist under Jest. Its own setup
// swaps in stand-ins (loaded only by tests that render a gesture); a package with its own mock keeps that one.
require('react-native-gesture-handler/jestSetup');

// Its gestures run as worklets, which have no runtime here either: the library's own mock runs them as plain functions.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));

// Modals take turns on iOS (@resgrid/ui NativeModal), each until the one before has left the screen. Jest has no screen to
// leave, so one is gone as soon as it closes, and a modal the last test left open never holds up the next test's.
beforeEach(() => require('@resgrid/ui/native-modal/window-turn').resetModalWindowTurns({ waitsForDismissal: false }));
