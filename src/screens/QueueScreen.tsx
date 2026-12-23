import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Shuffle, Trash2 } from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DraggableReorderRow } from '../components/DraggableReorderRow';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { SongRow } from '../components/SongRow';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, spacing, typography } from '../theme';
import { Song } from '../types/music';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Queue'>;

export function QueueScreen({ navigation }: Props): React.JSX.Element {
  const queue = usePlayerStore(state => state.queue);
  const currentTrack = usePlayerStore(state => state.currentTrack);
  const skipToQueueIndex = usePlayerStore(state => state.skipToQueueIndex);
  const removeFromQueue = usePlayerStore(state => state.removeFromQueue);
  const moveQueueItem = usePlayerStore(state => state.moveQueueItem);
  const clearQueue = usePlayerStore(state => state.clearQueue);
  const shuffleQueue = usePlayerStore(state => state.shuffleQueue);

  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const activeId = String(currentTrack?.id ?? '');
  const rawActiveIdx = activeId
    ? queue.findIndex(t => String(t.id ?? '') === activeId)
    : -1;
  const startIndex = rawActiveIdx >= 0 ? rawActiveIdx : 0;
  const upcomingQueue = queue.slice(startIndex);

  const displaySongs: Song[] = upcomingQueue.map((track, idx) => ({
    id: String(track.id ?? `track-${startIndex + idx}`),
    title: track.title ?? 'Unknown Title',
    artist: track.artist ?? 'Unknown Artist',
    album: track.album ?? 'Local Library',
    durationSec: Math.max(1, Math.round(track.duration ?? 0)),
    artworkColor: colors.SURFACE_SECONDARY,
    artworkInitials: (track.title ?? 'IS').slice(0, 2).toUpperCase(),
    artworkUri: typeof track.artwork === 'string' ? track.artwork : undefined,
    dateAdded: '',
  }));

  const handleDragStart = useCallback((idx: number) => {
    setDraggingIndex(idx);
    setDragOffsetY(0);
  }, []);

  const handleDragMove = useCallback((offset: number) => {
    setDragOffsetY(offset);
  }, []);

  const handleDragEnd = useCallback(
    (fromIndex: number, toIndex: number) => {
      setDraggingIndex(null);
      setDragOffsetY(0);
      if (fromIndex !== toIndex) {
        void moveQueueItem(startIndex + fromIndex, startIndex + toIndex);
      }
    },
    [moveQueueItem, startIndex],
  );

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title="Up Next"
        subtitle={`${displaySongs.length} tracks in queue`}
        onBack={() => navigation.goBack()}
        rightSlot={
          displaySongs.length > 0 ? (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  void shuffleQueue();
                }}
                hitSlop={8}
                style={styles.actionPill}>
                <Shuffle size={16} color={colors.PRIMARY_GOLD} />
              </Pressable>
              <Pressable
                onPress={() => {
                  void clearQueue();
                }}
                hitSlop={8}
                style={styles.actionPill}>
                <Trash2 size={16} color={colors.ERROR} />
              </Pressable>
            </View>
          ) : undefined
        }
      />
      <FlatList
        data={displaySongs}
        scrollEnabled={draggingIndex === null}
        keyExtractor={(item, idx) => `${item.id}-${idx}`}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          displaySongs.length > 0 ? (
            <View style={styles.sectionLabel}>
              <Text style={styles.overline}>
                DRAG HANDLE TO REORDER • PLAYING ORDER
              </Text>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Queue is empty</Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <DraggableReorderRow
            index={index}
            totalCount={displaySongs.length}
            isDragging={draggingIndex === index}
            dragOffsetY={dragOffsetY}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}>
            <SongRow
              song={item}
              isActive={item.id === activeId}
              onPress={() => {
                void skipToQueueIndex(startIndex + index);
                navigation.goBack();
              }}
              onRemove={
                item.id !== activeId
                  ? () => {
                      void removeFromQueue(startIndex + index);
                    }
                  : undefined
              }
            />
          </DraggableReorderRow>
        )}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  actionPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.SURFACE_SECONDARY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingHorizontal: spacing.base,
    paddingBottom: spacing.xl,
  },
  sectionLabel: {
    marginBottom: spacing.sm,
  },
  overline: {
    ...typography.overline,
    color: colors.TEXT_SECONDARY,
  },
  empty: {
    paddingTop: spacing.xxxl,
    alignItems: 'center',
  },
  emptyText: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
  },
});
