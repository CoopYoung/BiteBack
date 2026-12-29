export const COLORS = {
  // Primary brand colors
  primary: '#00D9A3', // Teal accent
  dark: '#0F0F0F', // Matte black
  white: '#FFFFFF',

  // Value score colors (heat map)
  excellent: '#10B981', // Green (150+ cals/$)
  good: '#F59E0B', // Amber (50-150 cals/$)
  poor: '#EF4444', // Red (<50 cals/$)

  // Neutral palette
  gray100: '#F3F4F6',
  gray200: '#E5E7EB',
  gray300: '#D1D5DB',
  gray400: '#9CA3AF',
  gray500: '#6B7280',
  gray600: '#4B5563',
  gray700: '#374151',
  gray800: '#1F2937',
  gray900: '#111827',

  // Semantic colors
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#3B82F6',

  // Bitter Scale bands
  bitterSweet: '#10B981',
  bitterSolid: '#00D9A3',
  bitterMeh: '#F59E0B',
  bitterAvoid: '#EF4444',
};

/** 4/8/16/24/32/48/80 spacing scale. */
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
  display: 24,
  hero: 32,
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
  minTouch: MIN_TOUCH,
  pagePadding: PAGE_PADDING,
  labelToInput: LABEL_TO_INPUT,
  fieldGap: FIELD_GAP,
  sectionGap: SECTION_GAP,
};
