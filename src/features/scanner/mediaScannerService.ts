import { NativeModules } from 'react-native';
import { getDatabase } from '../../database/client';
import { runMigrations } from '../../database/migrations';
import {
  ScannedAudioRecord,
  SyncSummary,
  syncScannedSongs,
} from '../../database/songRepository';

export interface AudioFolder {
  path: string;
  displayName: string;
  trackCount: number;
}

export interface ScanFilterOptions {
  folders?: string[];
  minDurationSec?: number;
}

interface NativeMediaScanner {
  scanAudioFiles: () => Promise<ScannedAudioRecord[]>;
  scanAudioFilesWithOptions?: (
    folders: string[] | null,
    minDurationSec: number,
  ) => Promise<ScannedAudioRecord[]>;
  getAudioFolders?: () => Promise<AudioFolder[]>;
  shareAudioFile?: (uri: string, title: string) => Promise<boolean>;
  setAsRingtone?: (uri: string) => Promise<'GRANTED' | 'PERMISSION_REQUIRED'>;
  exportBackupJson?: (filename: string, jsonContent: string) => Promise<string>;
  pickBackupJson?: () => Promise<string>;
  pickImageFromGallery?: () => Promise<string>;
  deleteAudioFile?: (uri: string) => Promise<boolean>;
}

function getNativeScanner(): NativeMediaScanner {
  const scanner = NativeModules.MediaScanner as NativeMediaScanner | undefined;
  if (!scanner || typeof scanner.scanAudioFiles !== 'function') {
    throw new Error('MediaScanner native module is not available.');
  }
  return scanner;
}

export async function getAudioFolders(): Promise<AudioFolder[]> {
  const scanner = getNativeScanner();
  if (typeof scanner.getAudioFolders !== 'function') {
    return [];
  }
  return scanner.getAudioFolders();
}

export async function scanAndSyncLocalMusic(
  options?: ScanFilterOptions,
): Promise<SyncSummary> {
  const db = getDatabase();
  await runMigrations(db);
  const scanner = getNativeScanner();

  const folders = options?.folders ?? [];
  const minDurationSec = options?.minDurationSec ?? 0;

  let scanned: ScannedAudioRecord[];
  if (
    typeof scanner.scanAudioFilesWithOptions === 'function' &&
    (folders.length > 0 || minDurationSec > 0)
  ) {
    scanned = await scanner.scanAudioFilesWithOptions(
      folders.length > 0 ? folders : null,
      minDurationSec,
    );
  } else {
    scanned = await scanner.scanAudioFiles();
  }

  return syncScannedSongs(db, scanned);
}

export async function shareAudioFile(
  uri: string,
  title: string,
): Promise<boolean> {
  const scanner = getNativeScanner();
  if (typeof scanner.shareAudioFile !== 'function' || !uri) {
    return false;
  }
  return scanner.shareAudioFile(uri, title);
}

export async function setAsRingtone(
  uri: string,
): Promise<'GRANTED' | 'PERMISSION_REQUIRED' | 'UNAVAILABLE'> {
  const scanner = getNativeScanner();
  if (typeof scanner.setAsRingtone !== 'function' || !uri) {
    return 'UNAVAILABLE';
  }
  return scanner.setAsRingtone(uri);
}

export async function exportBackupJson(
  filename: string,
  jsonContent: string,
): Promise<string> {
  const scanner = getNativeScanner();
  if (typeof scanner.exportBackupJson !== 'function') {
    throw new Error('Backup export is unavailable on this device.');
  }
  return scanner.exportBackupJson(filename, jsonContent);
}

export async function pickBackupJson(): Promise<string> {
  const scanner = getNativeScanner();
  if (typeof scanner.pickBackupJson !== 'function') {
    throw new Error('Backup picker is unavailable on this device.');
  }
  return scanner.pickBackupJson();
}

export async function pickImageFromGallery(): Promise<string> {
  const scanner = getNativeScanner();
  if (typeof scanner.pickImageFromGallery !== 'function') {
    return '';
  }
  return scanner.pickImageFromGallery();
}

export async function deleteAudioFile(uri: string): Promise<boolean> {
  const scanner = getNativeScanner();
  if (typeof scanner.deleteAudioFile !== 'function' || !uri) {
    return false;
  }
  return scanner.deleteAudioFile(uri);
}
