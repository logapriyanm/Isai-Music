import React, { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Disc,
  Info,
  ListEnd,
  ListPlus,
  ListStart,
  Mic,
  Music,
  Pencil,
  Share2,
  Trash2,
  User,
  X,
} from 'lucide-react-native';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  DbSongMetadataInput,
  getSongMetadataByIdInDb,
  upsertSongMetadataBatchInDb,
} from '../database/songRepository';
import {
  setAsRingtone,
  shareAudioFile,
} from '../features/scanner/mediaScannerService';
import {
  addSongAlias,
  getSongAliases,
  removeSongAlias,
} from '../features/voice/commandMatcher';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';
import { Song } from '../types/music';
import { RootStackParamList } from '../types/navigation';
import { formatDuration } from '../utils/formatters';

type RootNav = NativeStackNavigationProp<RootStackParamList>;

interface SongOptionsModalProps {
  visible: boolean;
  song: Song | null;
  onClose: () => void;
  onAddToPlaylist: (song: Song) => void;
}

function formatBytesToMb(bytes?: number): string {
  if (!bytes || bytes <= 0) {
    return 'Unknown';
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SongOptionsModal({
  visible,
  song,
  onClose,
  onAddToPlaylist,
}: SongOptionsModalProps): React.JSX.Element {
  const [mode, setMode] = useState<'menu' | 'info' | 'edit' | 'aliases'>('menu');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftArtist, setDraftArtist] = useState('');
  const [draftAlbum, setDraftAlbum] = useState('');
  const [draftActor, setDraftActor] = useState('');
  const [draftMovie, setDraftMovie] = useState('');
  const [draftDirector, setDraftDirector] = useState('');
  const [draftYear, setDraftYear] = useState('');
  const [draftMoodTags, setDraftMoodTags] = useState('');
  const [songMeta, setSongMeta] = useState<DbSongMetadataInput | null>(null);

  useEffect(() => {
    if (!visible || !song) {
      return;
    }
    const id = Number(song.id);
    if (!Number.isFinite(id) || id <= 0) {
      return;
    }
    let cancelled = false;
    const db = getDatabase();
    void runMigrations(db)
      .then(() => getSongMetadataByIdInDb(db, id))
      .then(meta => {
        if (!cancelled) {
          setSongMeta(meta);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSongMeta(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [visible, song]);
  const [aliases, setAliases] = useState<Array<{ id: number; alias: string }>>([]);
  const [draftAlias, setDraftAlias] = useState('');
  const navigation = useNavigation<RootNav>();
  const dbSongsById = useLibraryStore(state => state.dbSongsById);
  const updateSongMetadata = useLibraryStore(state => state.updateSongMetadata);
  const deleteSongFromDevice = useLibraryStore(
    state => state.deleteSongFromDevice,
  );
  const playNextInQueue = usePlayerStore(state => state.playNextInQueue);
  const addToQueue = usePlayerStore(state => state.addToQueue);

  if (!song) {
    return <View />;
  }

  const dbRow = dbSongsById[song.id];

  const handleClose = () => {
    setMode('menu');
    onClose();
  };

  const openEdit = () => {
    setDraftTitle(song.title);
    setDraftArtist(song.artist);
    setDraftAlbum(song.album);
    setDraftActor(songMeta?.actor ?? '');
    setDraftMovie(songMeta?.movie ?? song.album);
    setDraftDirector(songMeta?.musicDirector ?? '');
    setDraftYear(
      songMeta && songMeta.releaseYear > 0 ? String(songMeta.releaseYear) : '',
    );
    setDraftMoodTags(songMeta?.moodTags ?? '');
    setMode('edit');
  };

  const openAliases = async () => {
    setDraftAlias('');
    setMode('aliases');
    try {
      const db = getDatabase();
      const rows = await getSongAliases(db, Number(song.id));
      setAliases(rows);
    } catch {
      setAliases([]);
    }
  };

  const handleAddAlias = async () => {
    const clean = draftAlias.trim();
    if (!clean) {
      return;
    }
    try {
      const db = getDatabase();
      await addSongAlias(db, Number(song.id), clean);
      const rows = await getSongAliases(db, Number(song.id));
      setAliases(rows);
      setDraftAlias('');
    } catch {
    }
  };

  const handleRemoveAlias = async (aliasId: number) => {
    try {
      const db = getDatabase();
      await removeSongAlias(db, aliasId);
      setAliases(prev => prev.filter(a => a.id !== aliasId));
    } catch {
    }
  };

  const handleSaveEdit = async () => {
    const cleanTitle = draftTitle.trim() || song.title;
    const cleanArtist = draftArtist.trim() || 'Unknown Artist';
    const cleanAlbum = draftAlbum.trim() || 'Unknown Album';
    await updateSongMetadata(song.id, {
      title: cleanTitle,
      artist: cleanArtist,
      album: cleanAlbum,
    });
    const numericId = Number(song.id);
    if (Number.isFinite(numericId) && numericId > 0) {
      const parsedYear = parseInt(draftYear.trim(), 10);
      const nextMeta: DbSongMetadataInput = {
        songId: numericId,
        actor: draftActor.trim(),
        movie: draftMovie.trim() || cleanAlbum,
        musicDirector: draftDirector.trim(),
        releaseYear: Number.isFinite(parsedYear) ? parsedYear : 0,
        moodTags: draftMoodTags.trim(),
      };
      try {
        const db = getDatabase();
        await runMigrations(db);
        await upsertSongMetadataBatchInDb(db, [nextMeta]);
        setSongMeta(nextMeta);
      } catch {
        // ignore secondary metadata persistence error
      }
    }
    handleClose();
  };

  const handleDeleteConfirm = () => {
    Alert.alert(
      'Delete Audio File',
      `Delete "${song.title}" permanently from your device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void deleteSongFromDevice(song.id, song.uri).then(() => {
              handleClose();
            });
          },
        },
      ],
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}>
      <Pressable onPress={handleClose} style={styles.backdrop}>
        <Pressable onPress={() => {}} style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text numberOfLines={1} style={styles.title}>
                {song.title}
              </Text>
              <Text numberOfLines={1} style={styles.subtitle}>
                {song.artist} • {song.album}
              </Text>
            </View>
            <Pressable onPress={handleClose} hitSlop={8}>
              <X size={20} color={colors.TEXT_PRIMARY} />
            </Pressable>
          </View>

          {mode === 'info' ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoLine}>
                Duration: {formatDuration(song.durationSec)}
              </Text>
              <Text style={styles.infoLine}>
                File Size: {formatBytesToMb(song.sizeBytes)}
              </Text>
              <Text style={styles.infoLine}>Date Added: {song.dateAdded}</Text>
              {songMeta?.actor ? (
                <Text style={styles.infoLine}>Actor / Hero: {songMeta.actor}</Text>
              ) : null}
              {songMeta?.movie ? (
                <Text style={styles.infoLine}>Movie: {songMeta.movie}</Text>
              ) : null}
              {songMeta?.musicDirector ? (
                <Text style={styles.infoLine}>
                  Music Director: {songMeta.musicDirector}
                </Text>
              ) : null}
              {songMeta && songMeta.releaseYear > 0 ? (
                <Text style={styles.infoLine}>
                  Year: {songMeta.releaseYear}
                </Text>
              ) : null}
              {songMeta?.moodTags ? (
                <Text style={styles.infoLine}>Mood: {songMeta.moodTags}</Text>
              ) : null}
              {song.uri ? (
                <Text numberOfLines={2} style={styles.infoUri}>
                  URI: {song.uri}
                </Text>
              ) : null}
              <Pressable
                onPress={() => setMode('menu')}
                style={styles.backBtn}>
                <Text style={styles.backBtnText}>Back to Options</Text>
              </Pressable>
            </View>
          ) : mode === 'edit' ? (
            <ScrollView
              style={styles.editScroll}
              showsVerticalScrollIndicator={false}>
              <View style={styles.editBox}>
                <Text style={styles.fieldLabel}>Title</Text>
                <TextInput
                  value={draftTitle}
                  onChangeText={setDraftTitle}
                  style={styles.input}
                  placeholder="Song Title"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Artist</Text>
                <TextInput
                  value={draftArtist}
                  onChangeText={setDraftArtist}
                  style={styles.input}
                  placeholder="Artist Name"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Album</Text>
                <TextInput
                  value={draftAlbum}
                  onChangeText={setDraftAlbum}
                  style={styles.input}
                  placeholder="Album Name"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Actor / Hero</Text>
                <TextInput
                  value={draftActor}
                  onChangeText={setDraftActor}
                  style={styles.input}
                  placeholder="e.g. Ajith Kumar, Vijay"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Movie</Text>
                <TextInput
                  value={draftMovie}
                  onChangeText={setDraftMovie}
                  style={styles.input}
                  placeholder="Movie Name"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Music Director</Text>
                <TextInput
                  value={draftDirector}
                  onChangeText={setDraftDirector}
                  style={styles.input}
                  placeholder="e.g. Anirudh, Yuvan, Ilaiyaraaja"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Release Year</Text>
                <TextInput
                  value={draftYear}
                  onChangeText={setDraftYear}
                  keyboardType="number-pad"
                  style={styles.input}
                  placeholder="e.g. 2025"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <Text style={styles.fieldLabel}>Mood Tags</Text>
                <TextInput
                  value={draftMoodTags}
                  onChangeText={setDraftMoodTags}
                  style={styles.input}
                  placeholder="e.g. melody, mass, sad"
                  placeholderTextColor={colors.TEXT_MUTED}
                />
                <View style={styles.editActions}>
                  <Pressable
                    onPress={() => setMode('menu')}
                    style={styles.cancelBtn}>
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void handleSaveEdit();
                    }}
                    style={styles.saveBtn}>
                    <Text style={styles.saveText}>Save Tags</Text>
                  </Pressable>
                </View>
              </View>
            </ScrollView>
          ) : mode === 'aliases' ? (
            <View style={styles.editBox}>
              <Text style={styles.fieldLabel}>
                Voice Nicknames (say "Play &lt;nickname&gt;" to Nancy)
              </Text>
              <View style={styles.aliasList}>
                {aliases.length === 0 ? (
                  <Text style={styles.infoLine}>
                    No nicknames yet. Add one below (e.g. "gym song").
                  </Text>
                ) : (
                  aliases.map(item => (
                    <View key={String(item.id)} style={styles.aliasChip}>
                      <Text style={styles.aliasChipText}>{item.alias}</Text>
                      <Pressable
                        onPress={() => {
                          void handleRemoveAlias(item.id);
                        }}
                        hitSlop={6}>
                        <X size={14} color={colors.AMOLED_BACKGROUND} />
                      </Pressable>
                    </View>
                  ))
                )}
              </View>
              <TextInput
                value={draftAlias}
                onChangeText={setDraftAlias}
                placeholder="e.g. gym song, morning vibe"
                placeholderTextColor={colors.TEXT_MUTED}
                style={styles.input}
              />
              <View style={styles.editActions}>
                <Pressable
                  onPress={() => setMode('menu')}
                  style={styles.cancelBtn}>
                  <Text style={styles.cancelText}>Back</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    void handleAddAlias();
                  }}
                  style={styles.saveBtn}>
                  <Text style={styles.saveText}>Add Nickname</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.actions}>
              <Pressable
                onPress={() => {
                  if (dbRow) {
                    void playNextInQueue(dbRow);
                  }
                  handleClose();
                }}
                style={styles.actionRow}>
                <ListStart size={20} color={colors.PRIMARY_GOLD} />
                <Text style={styles.actionText}>Play Next</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  if (dbRow) {
                    void addToQueue(dbRow);
                  }
                  handleClose();
                }}
                style={styles.actionRow}>
                <ListEnd size={20} color={colors.PRIMARY_GOLD} />
                <Text style={styles.actionText}>Add to Queue</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  const target = song;
                  handleClose();
                  onAddToPlaylist(target);
                }}
                style={styles.actionRow}>
                <ListPlus size={20} color={colors.PRIMARY_GOLD} />
                <Text style={styles.actionText}>Add to Playlist</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  const albumName = song.album;
                  handleClose();
                  navigation.navigate('Songs', { filterAlbum: albumName });
                }}
                style={styles.actionRow}>
                <Disc size={20} color={colors.TEXT_SECONDARY} />
                <Text style={styles.actionText}>Go to Album</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  const artistName = song.artist;
                  handleClose();
                  navigation.navigate('Songs', { filterArtist: artistName });
                }}
                style={styles.actionRow}>
                <User size={20} color={colors.TEXT_SECONDARY} />
                <Text style={styles.actionText}>Go to Artist</Text>
              </Pressable>

              {song.uri ? (
                <Pressable
                  onPress={() => {
                    const uri = song.uri ?? '';
                    const title = song.title;
                    handleClose();
                    if (uri) {
                      void shareAudioFile(uri, title);
                    }
                  }}
                  style={styles.actionRow}>
                  <Share2 size={20} color={colors.TEXT_SECONDARY} />
                  <Text style={styles.actionText}>Share Audio File</Text>
                </Pressable>
              ) : null}

              {song.uri ? (
                <Pressable
                  onPress={() => {
                    const uri = song.uri ?? '';
                    const title = song.title;
                    handleClose();
                    if (uri) {
                      void setAsRingtone(uri).then(status => {
                        if (status === 'GRANTED') {
                          Alert.alert('Ringtone Updated', `"${title}" is now your ringtone.`);
                        } else if (status === 'PERMISSION_REQUIRED') {
                          Alert.alert(
                            'Permission Needed',
                            'Allow "Modify system settings" on the screen that opened, then tap Set as Ringtone again.',
                          );
                        }
                      });
                    }
                  }}
                  style={styles.actionRow}>
                  <Music size={20} color={colors.PRIMARY_GOLD} />
                  <Text style={styles.actionText}>Set as Ringtone</Text>
                </Pressable>
              ) : null}

              <Pressable onPress={openEdit} style={styles.actionRow}>
                <Pencil size={20} color={colors.PRIMARY_GOLD} />
                <Text style={styles.actionText}>Edit Song Metadata</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  void openAliases();
                }}
                style={styles.actionRow}>
                <Mic size={20} color={colors.PRIMARY_GOLD} />
                <Text style={styles.actionText}>Voice Nicknames (Nancy)</Text>
              </Pressable>

              <Pressable
                onPress={() => setMode('info')}
                style={styles.actionRow}>
                <Info size={20} color={colors.TEXT_SECONDARY} />
                <Text style={styles.actionText}>Song Info & File Details</Text>
              </Pressable>

              <Pressable
                onPress={handleDeleteConfirm}
                style={styles.actionRow}>
                <Trash2 size={20} color={colors.ERROR} />
                <Text style={[styles.actionText, styles.deleteText]}>
                  Delete from Device
                </Text>
              </Pressable>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  editScroll: {
    maxHeight: 420,
  },
  sheet: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.base,
    paddingBottom: spacing.xxl,
    borderTopWidth: 1,
    borderColor: colors.BORDER,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.BORDER,
  },
  headerMeta: {
    flex: 1,
    paddingRight: spacing.md,
  },
  title: {
    ...typography.title2,
    color: colors.TEXT_PRIMARY,
  },
  subtitle: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  actions: {
    gap: spacing.xs,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  actionText: {
    ...typography.body,
    color: colors.TEXT_PRIMARY,
    fontWeight: '500',
  },
  deleteText: {
    color: colors.ERROR,
  },
  infoBox: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  infoLine: {
    ...typography.body,
    color: colors.TEXT_PRIMARY,
  },
  infoUri: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  backBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.SURFACE_ELEVATED,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  backBtnText: {
    ...typography.headline,
    color: colors.PRIMARY_GOLD,
    fontSize: 14,
  },
  editBox: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  fieldLabel: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: spacing.xs,
  },
  input: {
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.TEXT_PRIMARY,
    ...typography.body,
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  cancelBtn: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.SURFACE_SECONDARY,
  },
  cancelText: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
  },
  saveBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.PRIMARY_GOLD,
  },
  saveText: {
    ...typography.body,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  aliasList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  aliasChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.PRIMARY_GOLD,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  aliasChipText: {
    ...typography.caption,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
});
