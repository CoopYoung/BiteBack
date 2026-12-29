const React = require('react') as typeof import('react');
const { View, Text, Image, ScrollView, FlatList } = require('react-native') as typeof import('react-native');

const NOOP = () => undefined;
const ID = <T,>(value: T) => value;
const immediate = <T,>(factory: () => T) => factory();

function useSharedValue<T>(init: T) {
  const ref = { current: init };
  return {
    get: () => ref.current,
    set: (next: T | ((value: T) => T)) => {
      ref.current = typeof next === 'function' ? (next as (value: T) => T)(ref.current) : next;
    },
  };
}

const AnimatedView = React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
  React.createElement(View, { ...props, ref } as never),
);
const AnimatedText = React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
  React.createElement(Text, { ...props, ref } as never),
);

function createAnimatedComponent(Component: React.ComponentType<Record<string, unknown>>) {
  const Wrapped = React.forwardRef((props: Record<string, unknown>, ref: unknown) => {
    const { animatedProps, ...rest } = props;
    return React.createElement(Component, { ...rest, ...(animatedProps as object), ref } as never);
  });
  Wrapped.displayName = 'AnimatedComponent';
  return Wrapped;
}

const Animated = {
  View: AnimatedView,
  Text: AnimatedText,
  Image,
  ScrollView,
  FlatList,
  createAnimatedComponent,
};

module.exports = {
  __esModule: true,
  default: Animated,
  ...Animated,
  createAnimatedComponent,
  useSharedValue,
  useAnimatedStyle: immediate,
  useAnimatedProps: immediate,
  useAnimatedReaction: NOOP,
  useEvent: () => NOOP,
  useHandler: () => ({ context: {}, doDependenciesDiffer: false }),
  useReducedMotion: () => false,
  withTiming: (toValue: unknown, _config?: unknown, callback?: (finished: boolean) => void) => {
    callback?.(true);
    return toValue;
  },
  withSpring: (toValue: unknown, _config?: unknown, callback?: (finished: boolean) => void) => {
    callback?.(true);
    return toValue;
  },
  withDelay: (_delay: number, animation: unknown) => animation,
  withRepeat: ID,
  withSequence: (...animations: unknown[]) => animations[animations.length - 1],
  cancelAnimation: NOOP,
  interpolate: (value: number) => value,
  Extrapolation: { CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity' },
  ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
  Easing: {
    linear: ID,
    ease: ID,
    bezier: () => ID,
    in: ID,
    out: ID,
    inOut: ID,
  },
  FadeIn: {},
  FadeInDown: {},
  FadeOut: {},
};
