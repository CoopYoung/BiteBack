export const COLORS = {
  // Primary brand accent — reserved for primary actions
  primary: '#2EE6B0',
  dark: '#09090B',
  white: '#F4F4F5',

  // Value score colors (heat map)
  excellent: '#34D399',
  good: '#E8B84A',
  poor: '#F07167',

  // Neutral palette, recast as layered near-black surfaces
  gray100: '#F4F4F5',
  gray200: '#E4E4E7',
  gray300: '#D4D4D8',
  gray400: '#A1A1AA',
  gray500: '#8B8B93',
  gray600: '#52525B',
  gray700: '#2A2A2E',
  gray800: '#161618',
  gray900: '#111113',

  // Semantic colors
  success: '#34D399',
  warning: '#E8B84A',
  danger: '#F07167',
  info: '#7DD3FC',

  // Bitter Scale bands, tuned for WCAG AA on near-black
  bitterSweet: '#34D399',
  bitterSolid: '#38BDF8',
  bitterMeh: '#E8B84A',
  bitterAvoid: '#F07167',

  // Surfaces and type
  bg: '#09090B',
  surface: '#141416',
  surfaceRaised: '#1C1C1F',
  surfaceOverlay: '#242428',
  hairline: '#2A2A2E',
  text: '#F4F4F5',
  textSecondary: '#A1A1AA',
  textMuted: '#8B8B93',
  link: '#E4E4E7',
  onAccent: '#09090B',
};

/** 4/8/16/24/32/48 spacing scale. xxxl stays for existing section gaps. */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 80,
} as const;

/**
 * Five type sizes. Aliases keep existing THEME.fonts keys working
 * while collapsing one-off sizes onto the scale.
 */
export const TYPE = {
  caption: 12,
  body: 16,
  title: 20,
  display: 28,
  hero: 40,
} as const;

export const WEIGHT = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

export const TRACKING = {
  tight: -0.6,
  display: -1.2,
} as const;

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

export const MIN_TOUCH = 44;
export const PAGE_PADDING = SPACING.md;
export const LABEL_TO_INPUT = SPACING.sm;
export const FIELD_GAP = SPACING.lg;
export const SECTION_GAP = SPACING.xxl;

export function nestedRadius(outer: number, padding: number): number {
  return Math.max(0, outer - padding);
}

/** Frosted glass: blur, translucent fill, 1px hairline, soft diffuse shadow. */
export const GLASS = {
  blurIntensity: 42,
  tint: 'dark' as const,
  fill: 'rgba(20, 20, 22, 0.72)',
  fillStrong: 'rgba(20, 20, 22, 0.88)',
  hairline: 'rgba(255, 255, 255, 0.10)',
  sheenStart: 'rgba(255, 255, 255, 0.16)',
  sheenEnd: 'rgba(255, 255, 255, 0)',
  shadow: 'rgba(0, 0, 0, 0.38)',
} as const;

/** Very low-contrast aurora blobs for Home hero and onboarding only. */
export const AURORA = {
  teal: 'rgba(46, 230, 176, 0.11)',
  sky: 'rgba(56, 189, 248, 0.09)',
  amber: 'rgba(232, 184, 74, 0.07)',
  fade: 'rgba(9, 9, 11, 0)',
} as const;

export const TAB_BAR_BASE_HEIGHT = 72;

/** Motion tokens. Durations stay under 300ms except first-view count-up. */
export const MOTION = {
  pressInMs: 100,
  pressOutMs: 160,
  pressScale: 0.97,
  segmentMs: 220,
  countUpMs: 800,
  dialFillMs: 400,
  staggerMs: 40,
  staggerCap: 5,
  sheetMs: 300,
  successMs: 420,
  shakeMs: 280,
  digitMs: 220,
  skeletonMs: 700,
  revealMs: 180,
  toastMs: 220,
  toastExitMs: 180,
  toastHoldMs: 4000,
  rowMs: 180,
  tabMs: 220,
  easeOut: [0.23, 1, 0.32, 1] as const,
  easeInOut: [0.77, 0, 0.175, 1] as const,
  easeSheet: [0.32, 0.72, 0, 1] as const,
  springSettle: { duration: 400, dampingRatio: 1 },
  springSnap: { duration: 400, dampingRatio: 0.8 },
  springSheet: { duration: 300, dampingRatio: 1 },
  springSegment: { duration: 280, dampingRatio: 0.86 },
  springSuccess: { duration: 420, dampingRatio: 0.62 },
  springToggle: { duration: 320, dampingRatio: 0.68 },
} as const;

export const THEME = {
  colors: COLORS,
  spacing: SPACING,
  borderRadius: RADIUS,
  fonts: {
    xs: TYPE.caption,
    small: TYPE.caption,
    sm: TYPE.caption,
    base: TYPE.body,
    lg: TYPE.body,
    xl: TYPE.title,
    xxl: TYPE.display,
    xxxl: TYPE.hero,
  },
  weight: WEIGHT,
  tracking: TRACKING,
  minTouch: MIN_TOUCH,
  pagePadding: PAGE_PADDING,
  labelToInput: LABEL_TO_INPUT,
  fieldGap: FIELD_GAP,
  sectionGap: SECTION_GAP,
};
