# LOGI MUSIC — Development Documentation

## 1. Overview

**LOGI MUSIC** is an offline-first Android music player built with React Native CLI (Bare) + TypeScript and native Kotlin, featuring a local wake-word voice assistant (**"Hey LOGI"**) and on-device command execution.

- **Application ID**: `com.logi.music`
- **Target Device**: Realme 11 Pro (Android 15 / Realme UI 6.0)
- **Architecture**: Offline-first, no backend, no cloud database, no cloud AI.

---

## 2. Folder Structure

```text
LOGI_MUSIC/
├── android/                  # Native Android project (Kotlin + Gradle)
├── ios/                      # iOS project template
├── src/
│   ├── components/           # Reusable UI components
│   ├── screens/              # App screens
│   ├── navigation/           # React Navigation stacks & navigators
│   ├── features/             # Feature modules (scanner, player, voice)
│   ├── services/             # Platform & audio/voice services
│   ├── database/             # SQLite schema, migrations, queries
│   ├── store/                # Zustand state stores
│   ├── hooks/                # Custom React hooks
│   ├── theme/                # Design tokens & styling
│   ├── utils/                # Pure helper utilities
│   └── types/                # Shared TypeScript definitions
├── assets/                   # Static assets (fonts, images, wake-word models)
├── __tests__/                # Jest unit & component tests
├── App.tsx                   # Root application entry
├── DEVELOPMENT.md            # Project architecture & phase log
├── package.json
└── tsconfig.json
```

---

## 3. Environment & Dependency Compatibility

| Component | Version / Value | Notes |
| --- | --- | --- |
| Node.js | `v26.13.0` | Meets `>= 22.11.0` |
| npm | `11.20.0` | Package manager |
| Java JDK | OpenJDK `17.0.21.1` (Microsoft Build) | Installed at `~/.local/jdks/jdk-17` |
| Android SDK | Platform Tools `37.0.3`, API 35+ | Installed at `~/Android/Sdk` |
| Gradle | `9.4.1` (wrapper) | Configured in `gradle-wrapper.properties` |
| Kotlin | `2.2.0` | Configured in `android/build.gradle` |
| React Native | `0.88.1` (New Architecture / Fabric) | Bare CLI workflow |
| React | `19.3.0` | Bundled with RN 0.88.1 |
| TypeScript | `^6.0.3` | Strict mode enabled |
| Android `minSdkVersion` | `24` (Android 7.0) | Satisfies RN 0.88, Track Player, and Porcupine (`>= 21`) |
| Android `targetSdkVersion` | `36` | Compatible with Android 15 (API 35) on Realme 11 Pro |
| Android `compileSdkVersion` | `37` | Required by RN 0.88.1 template |
| `@react-navigation/native` | `^7.x` | With `@react-navigation/native-stack`, `react-native-screens`, `react-native-safe-area-context` |
| `zustand` | `^5.1.0` | State management |

---

## 4. Build & Verification Commands

Ensure environment variables are exported (or `android/local.properties` points to `sdk.dir`):

```bash
export JAVA_HOME="$HOME/.local/jdks/jdk-17"
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
```

### Typecheck, Lint, and Tests

```bash
npm run typecheck
npm run lint
npm test
```

### Build Debug APK

```bash
cd android
./gradlew assembleDebug
```

Output APK path:
`android/app/build/outputs/apk/debug/app-debug.apk`

---

## 5. Running on Realme 11 Pro (Android 15 / Realme UI 6.0)

1. On the Realme 11 Pro, open **Settings → About device → Version** and tap **Build number** 7 times to enable **Developer options**.
2. Open **Settings → Additional settings → Developer options** and enable:
   - **USB debugging**
   - **Disable permission monitoring** (recommended on Realme UI if `adb install` is blocked)
3. Connect the phone via USB and select **File Transfer / Android Auto** mode, then accept the RSA debugging prompt on the phone.
4. Verify the device is recognized:
   ```bash
   adb devices -l
   ```
5. Install and launch the debug build:
   ```bash
   npx react-native run-android
   ```
   Or install the APK directly:
   ```bash
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   ```

---

## 6. Completed Phases

- **Phase 0 — Project Inspection & Technical Foundation**: Completed. Environment provisioned (OpenJDK 17, Android SDK, ADB), React Native 0.88.1 TypeScript project initialized with `com.logi.music`, Kotlin & strict TypeScript configured, ESLint/Prettier/Jest verified, React Navigation + Zustand installed, folder structure and `FoundationScreen` created.
- **Phase 1 — Premium UI & Design System**: Completed. Added AMOLED dark theme system (`#08090D` canvas, `#171923` surface, `#202331` elevated surface, `#A78BFA` primary accent), `react-native-reanimated` + `react-native-worklets`, `lucide-react-native` + `react-native-svg`, `@react-navigation/bottom-tabs`, reusable components (`ScreenContainer`, `ScreenHeader`, `ArtworkTile`, `SectionHeader`, `SongRow`, `MiniPlayer`, `AnimatedMicOrb`), Zustand UI store (`useUiStore`), and all 13 screens (`Splash`, `Onboarding`, `Home`, `Library`, `Songs`, `Albums`, `Artists`, `Playlists`, `Search`, `NowPlaying`, `Queue`, `Settings`, `VoiceAssistant`) with realistic sample data.
- **Phase 2 — Local Music Discovery & SQLite**: Completed. Added Android `READ_MEDIA_AUDIO` (API 33+) & `READ_EXTERNAL_STORAGE` (API <= 32) permissions, native Kotlin `MediaScannerModule` (background executor, MediaStore query, invalid/duplicate filtering, content & album-art URIs), `@op-engineering/op-sqlite` schema & versioned migrations (`songs`, `playlists`, `playlist_songs`, `favorites`, `recently_played`, `playback_state`, `settings`) with indexes, chunked transactional upserts & incremental stale-record deletion, `useLibraryStore` pagination & SQLite search, and unit tests for 100/1,000/5,200 songs and permissions.
- **Phase 3 — Audio Playback Engine**: Completed. Integrated `react-native-track-player` (`4.1.2`) with `POST_NOTIFICATIONS` permission, background `playbackService` (remote play/pause/stop/next/prev/seek, audio focus & ducking, Bluetooth/lock-screen media buttons), `audioService` (`setupPlayer`, `playSong`, `playQueue`, `pause`, `resume`, `next`, `previous`, `seekTo`, `setShuffle`, `setRepeatMode`, `getCurrentTrack`), SQLite `playbackRepository` (`playback_state` & `recently_played` persistence/restore), `usePlayerStore`, `usePlayTrack` hook, and wired `MiniPlayer`, `NowPlayingScreen`, `QueueScreen`, `SongsScreen`, `LibraryScreen`, and `SearchScreen`.
- **Phase 4 — Native Android Wake-Word Proof of Concept**: Completed. Integrated `ai.picovoice:porcupine-android:4.0.2` with `RECORD_AUDIO`, `FOREGROUND_SERVICE`, and `FOREGROUND_SERVICE_MICROPHONE` permissions, Kotlin `WakeWordEngine`, `WakeWordService` (`START_NOT_STICKY`, Android 14+ microphone foreground service), `WakeWordNotification` (with Stop Listening action), `VoiceModule` / `VoicePackage`, `PICOVOICE_ACCESS_KEY` injection via `android/local.properties`, TypeScript `wakeWordService.ts`, and `VoiceAssistantScreen` diagnostics. Requires user-supplied `PICOVOICE_ACCESS_KEY` in `android/local.properties` and custom `hey_logi_android.ppn` in `android/app/src/main/assets/wake_words/`.
- **Phase 5 — Offline Speech Recognition**: Completed. Added Kotlin `SpeechRecognitionModule` using Android 12+ `SpeechRecognizer.isOnDeviceRecognitionAvailable` + `createOnDeviceSpeechRecognizer` (`EXTRA_PREFER_OFFLINE`, silence detection, 10s timeout, cancellation, no cloud fallback), TypeScript `speechTypes.ts`, `speechService.ts`, and `recognitionManager.ts`, plus unit tests (`__tests__/recognitionManager.test.ts`). On-device availability and `en-IN` / `ta-IN` offline language packs depend on the target Realme 11 Pro device; `sherpa-onnx` remains the documented fallback if on-device packs are unavailable.
- **Phase 6 — Voice Command Understanding**: Completed. Implemented deterministic local intent parser (`intentParser.ts`), SQLite fuzzy matcher (`commandMatcher.ts` with Levenshtein + token similarity and ambiguity detection), validated `commandExecutor.ts` supporting all 12 intents (`PLAY_SONG`, `PLAY_ARTIST`, `PLAY_ALBUM`, `PLAY_PLAYLIST`, `PAUSE`, `RESUME`, `NEXT`, `PREVIOUS`, `SHUFFLE`, `REPEAT`, `STOP`, `SEARCH`) for English and Tamil-English commands, and unit tests (`__tests__/voiceCommandEngine.test.ts`).
- **Phase 7 — Complete Voice Assistant Integration**: Completed. Connected Porcupine wake-word detection -> single-shot on-device speech recognition -> deterministic intent parser -> SQLite search -> Track Player execution via `useVoiceStore.ts`, added offline Android `TtsModule.kt` / `ttsService.ts` for optional spoken responses, wired `VoiceAssistantScreen.tsx` (diagnostics, manual trigger, stop button, live transcript, ambiguous song selector) and `SettingsScreen.tsx`, and verified wake-word handoff & return-to-listening in `__tests__/voiceIntegration.test.ts`.
- **Phase 8 — Performance, Security & Final Release**: Completed. Configured AMOLED cold-start splash background (`#08090D`), `versionName "1.0.0"`, gitignored `keystore.properties` release signing, verified no secrets/keys in source control, built `app-release.apk`, and documented privacy behaviour & Realme 11 Pro QA checklist.

---

## 7. Security, Privacy & Release Signing

### Privacy Guarantees
- **No audio uploads**: Wake-word detection (Picovoice Porcupine) and voice command parsing (`intentParser`, `commandMatcher`, `commandExecutor`) run 100% locally on-device. Speech recognition enforces `SpeechRecognizer.createOnDeviceSpeechRecognizer` (`EXTRA_PREFER_OFFLINE = true`) with cloud fallback disabled.
- **No hidden microphone recording**: Microphone capture only runs inside `WakeWordService` (`foregroundServiceType="microphone"`, `START_NOT_STICKY`) when explicitly enabled by the user while the app is visible, accompanied by an ongoing Android notification with a **Stop Listening** button.
- **No cloud storage or backend**: Song metadata and content URIs live solely in local SQLite (`logi_music.db`). Original audio files are never copied, moved, or uploaded.
- **Secret management**: `PICOVOICE_ACCESS_KEY` is read from gitignored `android/local.properties` (or env var) and never committed to git.

### Production Release Signing
1. Generate an upload/release keystore (keep outside git):
   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore android/app/logi-release.keystore -alias logi-music -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Create gitignored `android/keystore.properties`:
   ```properties
   storeFile=logi-release.keystore
   storePassword=YOUR_STORE_PASSWORD
   keyAlias=logi-music
   keyPassword=YOUR_KEY_PASSWORD
   ```
3. Build the release APK:
   ```bash
   cd android && ./gradlew assembleRelease
   ```
   Output: `android/app/build/outputs/apk/release/app-release.apk`

---

## 8. Final QA & Known Limitations

- **Automated Verification**: TypeScript strict check (`tsc --noEmit`), ESLint, 8 Jest test suites (36 tests covering repository chunked sync up to 5,200 songs, Android 13+ permissions, Track Player service, wake-word bridge, offline speech recognition manager, English/Tamil-English intent engine, and end-to-end voice store orchestration), and both Android `assembleDebug` and `assembleRelease` builds.
- **Real-Device Prerequisites (Realme 11 Pro)**:
  1. Add `PICOVOICE_ACCESS_KEY=...` to `android/local.properties` and place your trained `hey_logi_android.ppn` in `android/app/src/main/assets/wake_words/`.
  2. Connect Realme 11 Pro via USB (`adb devices -l`) and install `app-release.apk` (`adb install -r android/app/build/outputs/apk/release/app-release.apk`).
  3. Verify on-device offline speech packs (`en-IN` / `ta-IN`) in Airplane Mode, 5/30-minute wake-word stability, battery saver, lock-screen/Bluetooth controls, and 5,000+ song MediaStore scanning.

