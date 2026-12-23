// The one Reanimated stand-in for @resgrid/features' test setups: `jest.mock('react-native-reanimated', () =>
// require(<this file>))`. Reanimated's own mock (used by @resgrid/ui and @resgrid/app-shell) needs its Jest resolver, which
// the features config does not set. Values settle at once and animated components are React Native's own. Anything the
// shared packages start to use from Reanimated is added here, once, so no module's tests are left with an older copy.
const React = require('react');
const RN = require('react-native');

const passthrough = (value) => value;
const animated = { View: RN.View, Text: RN.Text, Image: RN.Image, ScrollView: RN.ScrollView, FlatList: RN.FlatList, createAnimatedComponent: passthrough };

// A callable proxy: gluestack chains layout animations (`FadeIn.duration(200).easing(...)`).
const layoutAnimation = new Proxy(function layoutAnimationStandIn() {}, { get: () => layoutAnimation, apply: () => layoutAnimation });

const LAYOUT_ANIMATIONS = [
  'FadeIn',
  'FadeOut',
  'ZoomIn',
  'ZoomOut',
  'SlideInUp',
  'SlideInDown',
  'SlideInLeft',
  'SlideInRight',
  'SlideOutUp',
  'SlideOutDown',
  'SlideOutLeft',
  'SlideOutRight',
  'Layout',
  'LinearTransition',
];

const createSharedValue = (initial) => {
  const box = {
    value: initial,
    get: () => box.value,
    set: (next) => {
      box.value = next instanceof Function ? next(box.value) : next;
    },
  };

  return box;
};

module.exports = {
  __esModule: true,
  default: animated,
  ...animated,
  // One value per component instance, as the real hook keeps.
  useSharedValue: (initial) => React.useState(() => createSharedValue(initial))[0],
  useAnimatedStyle: () => ({}),
  useDerivedValue: (read) => ({ value: read(), get: read }),
  useAnimatedProps: () => ({}),
  useAnimatedReaction: () => undefined,
  useReducedMotion: () => false,
  // What a Gesture Handler detector (the bottom sheet's handle) reads from Reanimated.
  isSharedValue: () => false,
  useEvent: () => () => undefined,
  useHandler: () => ({ doDependenciesDiffer: false, context: {} }),
  setGestureState: () => undefined,
  withTiming: passthrough,
  withSpring: passthrough,
  withRepeat: passthrough,
  withSequence: (...values) => values[values.length - 1],
  withDelay: (_delay, value) => value,
  cancelAnimation: () => undefined,
  runOnJS: passthrough,
  interpolate: () => 0,
  ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
  Extrapolation: { CLAMP: 'clamp' },
  Easing: { linear: passthrough, ease: passthrough, in: passthrough, out: passthrough, inOut: passthrough, bezier: () => passthrough },
  ...Object.fromEntries(LAYOUT_ANIMATIONS.map((name) => [name, layoutAnimation])),
};
