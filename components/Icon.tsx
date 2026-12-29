import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '@/constants/colors';

export const ICON_NAMES = {
  home: 'home-outline',
  camera: 'camera-outline',
  image: 'image-outline',
  leaderboard: 'stats-chart-outline',
  map: 'location-outline',
  profile: 'person-outline',
  back: 'chevron-back',
  chevron: 'chevron-forward',
  share: 'share-outline',
  settings: 'settings-outline',
  logout: 'log-out-outline',
  check: 'checkmark',
  close: 'close',
  bell: 'notifications-outline',
  receipt: 'receipt-outline',
  compare: 'git-compare-outline',
  trophy: 'trophy-outline',
  medal: 'medal-outline',
  star: 'star-outline',
  users: 'people-outline',
  compass: 'compass-outline',
  scale: 'scale-outline',
  thumbsUp: 'thumbs-up-outline',
  download: 'download-outline',
  document: 'document-text-outline',
  info: 'information-circle-outline',
  trash: 'trash-outline',
  shield: 'shield-outline',
  calendar: 'calendar-outline',
} as const

export type IconName = keyof typeof ICON_NAMES;

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

/** One monochrome line icon set for the whole app. */
export function Icon({ name, size = 24, color = COLORS.white }: IconProps) {
  return <Ionicons name={ICON_NAMES[name]} size={size} color={color} />;
}
