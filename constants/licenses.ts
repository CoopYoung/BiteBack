export interface OpenSourceLicense {
  name: string;
  version: string;
  license: string;
}

/** Production packages shipped with the app, with the license named in each package. */
export const OPEN_SOURCE_LICENSES: OpenSourceLicense[] = [
  { name: '@expo/vector-icons', version: '15.1.1', license: 'MIT' },
  { name: '@lucide/lab', version: '0.1.2', license: 'ISC' },
  { name: '@react-native-async-storage/async-storage', version: '2.2.0', license: 'MIT' },
  { name: '@react-navigation/bottom-tabs', version: '7.15.2', license: 'MIT' },
  { name: '@react-navigation/native', version: '7.1.31', license: 'MIT' },
  { name: '@supabase/supabase-js', version: '2.98.0', license: 'MIT' },
  { name: 'base64-arraybuffer', version: '1.0.2', license: 'MIT' },
  { name: 'expo', version: '54.0.33', license: 'MIT' },
  { name: 'expo-blur', version: '15.0.8', license: 'MIT' },
  { name: 'expo-camera', version: '17.0.10', license: 'MIT' },
  { name: 'expo-constants', version: '18.0.13', license: 'MIT' },
  { name: 'expo-file-system', version: '19.0.24', license: 'MIT' },
  { name: 'expo-font', version: '14.0.11', license: 'MIT' },
  { name: 'expo-haptics', version: '15.0.8', license: 'MIT' },
  { name: 'expo-image-picker', version: '17.0.10', license: 'MIT' },
  { name: 'expo-linear-gradient', version: '15.0.8', license: 'MIT' },
  { name: 'expo-linking', version: '8.0.11', license: 'MIT' },
  { name: 'expo-router', version: '6.0.23', license: 'MIT' },
  { name: 'expo-sharing', version: '14.0.8', license: 'MIT' },
  { name: 'expo-splash-screen', version: '31.0.13', license: 'MIT' },
  { name: 'expo-status-bar', version: '3.0.9', license: 'MIT' },
  { name: 'expo-symbols', version: '1.0.8', license: 'MIT' },
  { name: 'expo-system-ui', version: '6.0.9', license: 'MIT' },
  { name: 'expo-web-browser', version: '15.0.10', license: 'MIT' },
  { name: 'lucide-react-native', version: '0.544.0', license: 'ISC' },
  { name: 'react', version: '19.1.0', license: 'MIT' },
  { name: 'react-dom', version: '19.1.0', license: 'MIT' },
  { name: 'react-native', version: '0.81.4', license: 'MIT' },
  { name: 'react-native-gesture-handler', version: '2.28.0', license: 'MIT' },
  { name: 'react-native-maps', version: '1.20.1', license: 'MIT' },
  { name: 'react-native-reanimated', version: '4.1.6', license: 'MIT' },
  { name: 'react-native-safe-area-context', version: '5.6.2', license: 'MIT' },
  { name: 'react-native-screens', version: '4.16.0', license: 'MIT' },
  { name: 'react-native-svg', version: '15.12.1', license: 'MIT' },
  { name: 'react-native-url-polyfill', version: '2.0.0', license: 'MIT' },
  { name: 'react-native-view-shot', version: '4.0.3', license: 'MIT' },
  { name: 'react-native-web', version: '0.21.2', license: 'MIT' },
  { name: 'react-native-webview', version: '13.15.0', license: 'MIT' },
  { name: 'ts-node', version: '10.9.2', license: 'MIT' },
];
