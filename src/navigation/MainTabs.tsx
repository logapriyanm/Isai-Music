import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BottomTabBar,
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Home, Library, Mic, Music2, Search } from 'lucide-react-native';
import { MiniPlayer } from '../components/MiniPlayer';
import { HomeScreen } from '../screens/HomeScreen';
import { LibraryScreen } from '../screens/LibraryScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { SongsScreen } from '../screens/SongsScreen';
import { VoiceAssistantScreen } from '../screens/VoiceAssistantScreen';
import { colors } from '../theme';
import { useAccentTheme } from '../theme/useAccentTheme';
import { MainTabParamList, RootStackParamList } from '../types/navigation';

const Tab = createBottomTabNavigator<MainTabParamList>();

type RootNav = NativeStackNavigationProp<RootStackParamList>;

function TabBarWithMiniPlayer(props: BottomTabBarProps): React.JSX.Element {
  const navigation = useNavigation<RootNav>();

  return (
    <View style={styles.tabFooter}>
      <MiniPlayer onPress={() => navigation.navigate('NowPlaying')} />
      <BottomTabBar {...props} />
    </View>
  );
}

const renderHomeIcon = ({ color, size }: { color: string; size: number }) => (
  <Home size={size} color={color} />
);
const renderIsaiIcon = ({ color, size }: { color: string; size: number }) => (
  <Music2 size={size} color={color} />
);
const renderLibraryIcon = ({ color, size }: { color: string; size: number }) => (
  <Library size={size} color={color} />
);
const renderSearchIcon = ({ color, size }: { color: string; size: number }) => (
  <Search size={size} color={color} />
);
const renderVoiceIcon = ({ color, size }: { color: string; size: number }) => (
  <Mic size={size} color={color} />
);

const renderTabBar = (props: BottomTabBarProps) => (
  <TabBarWithMiniPlayer {...props} />
);

export function MainTabs(): React.JSX.Element {
  const accent = useAccentTheme();

  return (
    <Tab.Navigator
      tabBar={renderTabBar}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: accent.primaryAccent,
        tabBarInactiveTintColor: colors.TEXT_SECONDARY,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
      }}>
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ tabBarIcon: renderHomeIcon }}
      />
      <Tab.Screen
        name="Isai"
        component={SongsScreen as React.ComponentType<object>}
        options={{
          title: 'Isai',
          tabBarIcon: renderIsaiIcon,
        }}
      />
      <Tab.Screen
        name="Library"
        component={LibraryScreen}
        options={{ tabBarIcon: renderLibraryIcon }}
      />
      <Tab.Screen
        name="Search"
        component={SearchScreen}
        options={{ tabBarIcon: renderSearchIcon }}
      />
      <Tab.Screen
        name="VoiceAssistant"
        component={VoiceAssistantScreen}
        options={{
          title: 'Nancy',
          tabBarIcon: renderVoiceIcon,
        }}
      />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  tabFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
  },
  tabBar: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderTopColor: colors.BORDER,
    borderTopWidth: 1,
    height: 62,
    paddingBottom: 6,
    paddingTop: 6,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
});
