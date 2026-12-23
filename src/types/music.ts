export type RepeatMode = 'off' | 'all' | 'one';

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  artworkColor: string;
  artworkInitials: string;
  artworkUri?: string;
  sizeBytes?: number;
  uri?: string;
  isFavorite?: boolean;
  dateAdded: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  year: number;
  songCount: number;
  artworkColor: string;
  artworkInitials: string;
  artworkUri?: string;
}

export interface Artist {
  id: string;
  name: string;
  albumCount: number;
  songCount: number;
  accentColor: string;
  initials: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  songIds: string[];
  accentColor: string;
}

