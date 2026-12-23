import { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Isai: undefined;
  Library: undefined;
  Search: undefined;
  VoiceAssistant: undefined;
};

export type RootStackParamList = {
  Splash: undefined;
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  Songs:
    | {
        filterAlbum?: string;
        filterArtist?: string;
        filterActor?: string;
        filterMusicDirector?: string;
        filterDecade?: { label: string; startYear: number; endYear: number };
        filterFavorites?: boolean;
        filterMode?: 'mostPlayed' | 'recentPlayed' | 'recentAdded' | 'neverPlayed';
      }
    | undefined;
  Albums: undefined;
  Artists: undefined;
  Playlists: undefined;
  PlaylistDetail: { playlistId: number; playlistName: string; coverUri?: string };
  NowPlaying: undefined;
  Queue: undefined;
  Settings: undefined;
  Stats: undefined;
};
