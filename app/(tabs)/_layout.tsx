import { View } from 'react-native';
import { Tabs } from 'expo-router';
import { Home, Camera, TrendingUp, User } from 'lucide-react-native';
import { COLORS } from '@/constants/colors';
import { DemoBanner } from '@/components/DemoBanner';

export default function TabLayout() {
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.dark }}>
      <DemoBanner />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: COLORS.primary,
          tabBarInactiveTintColor: COLORS.gray500,
          tabBarStyle: {
            backgroundColor: COLORS.dark,
            borderTopColor: COLORS.gray800,
            paddingBottom: 8,
            paddingTop: 8,
          },
        }}
      >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: 'Scan',
          tabBarIcon: ({ color, size }) => <Camera size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: 'Leaderboard',
          tabBarIcon: ({ color, size }) => <TrendingUp size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <User size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="results"
        options={{
          href: null, // Hide from tab bar
        }}
      />
    </Tabs>
    </View>
  );
}
