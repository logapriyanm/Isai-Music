package com.logi.music.media

import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.app.RecoverableSecurityException
import android.content.Context
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.Settings
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.logi.music.widget.IsaiWidgetProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.io.File
import java.util.concurrent.Executors

class MediaScannerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQUEST_PICK_IMAGE = 4101
        private const val REQUEST_DELETE_AUDIO = 4102
        private const val REQUEST_PICK_BACKUP = 4103
    }

    private val executor = Executors.newSingleThreadExecutor()
    private var pendingImagePromise: Promise? = null
    private var pendingDeletePromise: Promise? = null
    private var pendingDeleteUri: Uri? = null
    private var pendingBackupPromise: Promise? = null

    private val activityListener: ActivityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity,
            requestCode: Int,
            resultCode: Int,
            data: Intent?,
        ) {
            if (requestCode == REQUEST_PICK_IMAGE) {
                val promise = pendingImagePromise
                pendingImagePromise = null
                if (promise == null) {
                    return
                }
                if (resultCode == Activity.RESULT_OK && data?.data != null) {
                    val uri = data.data!!
                    try {
                        reactApplicationContext.contentResolver.takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION,
                        )
                    } catch (_: Exception) {
                    }
                    promise.resolve(uri.toString())
                } else {
                    promise.resolve("")
                }
            } else if (requestCode == REQUEST_DELETE_AUDIO) {
                val promise = pendingDeletePromise
                val targetUri = pendingDeleteUri
                pendingDeletePromise = null
                pendingDeleteUri = null
                if (promise == null) {
                    return
                }
                if (resultCode == Activity.RESULT_OK) {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R && targetUri != null) {
                        try {
                            reactApplicationContext.contentResolver.delete(targetUri, null, null)
                        } catch (_: Exception) {
                        }
                    }
                    promise.resolve(true)
                } else {
                    promise.resolve(false)
                }
            } else if (requestCode == REQUEST_PICK_BACKUP) {
                val promise = pendingBackupPromise
                pendingBackupPromise = null
                if (promise == null) {
                    return
                }
                if (resultCode == Activity.RESULT_OK && data?.data != null) {
                    val uri = data.data!!
                    executor.execute {
                        try {
                            val text = reactApplicationContext.contentResolver
                                .openInputStream(uri)
                                ?.bufferedReader(Charsets.UTF_8)
                                ?.use { it.readText() }
                                .orEmpty()
                            promise.resolve(text)
                        } catch (ex: Exception) {
                            promise.reject("BACKUP_READ_ERROR", ex.message ?: "Unable to read backup file.", ex)
                        }
                    }
                } else {
                    promise.resolve("")
                }
            }
        }
    }

    init {
        reactContext.addActivityEventListener(activityListener)
    }

    override fun getName(): String = "MediaScanner"

    @ReactMethod
    fun getAudioFolders(promise: Promise) {
        executor.execute {
            try {
                val resolver = reactApplicationContext.contentResolver
                val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                val folderColumn = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    MediaStore.Audio.Media.RELATIVE_PATH
                } else {
                    @Suppress("DEPRECATION")
                    MediaStore.Audio.Media.DATA
                }

                val projection = arrayOf(
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.MIME_TYPE,
                    folderColumn,
                )

                val selection =
                    "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND " +
                        "${MediaStore.Audio.Media.DURATION} > 0 AND " +
                        "${MediaStore.Audio.Media.SIZE} > 0"

                val counts = LinkedHashMap<String, Int>()
                resolver.query(collection, projection, selection, null, null)?.use { cursor ->
                    val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
                    val folderCol = cursor.getColumnIndex(folderColumn)
                    while (cursor.moveToNext()) {
                        val mimeType = cursor.getString(mimeCol)?.lowercase() ?: ""
                        if (!isSupportedAudioMime(mimeType)) {
                            continue
                        }
                        val rawFolder = if (folderCol >= 0) cursor.getString(folderCol) else null
                        val folderPath = normalizeFolderPath(rawFolder)
                        counts[folderPath] = (counts[folderPath] ?: 0) + 1
                    }
                }

                val sorted = counts.entries.sortedByDescending { it.value }
                val results = Arguments.createArray()
                for ((path, count) in sorted) {
                    val trimmed = path.trimEnd('/')
                    val displayName = trimmed.substringAfterLast('/').ifEmpty { "Internal Storage" }
                    val item = Arguments.createMap().apply {
                        putString("path", path)
                        putString("displayName", displayName)
                        putInt("trackCount", count)
                    }
                    results.pushMap(item)
                }
                promise.resolve(results)
            } catch (sec: SecurityException) {
                promise.reject("PERMISSION_DENIED", "Audio storage permission denied or revoked.", sec)
            } catch (ex: Exception) {
                promise.reject("FOLDER_SCAN_ERROR", ex.message ?: "Failed to list audio folders.", ex)
            }
        }
    }

    @ReactMethod
    fun scanAudioFiles(promise: Promise) {
        scanAudioFilesInternal(null, 0, promise)
    }

    @ReactMethod
    fun scanAudioFilesWithOptions(
        folders: ReadableArray?,
        minDurationSec: Int,
        promise: Promise,
    ) {
        val folderSet = if (folders != null && folders.size() > 0) {
            val set = HashSet<String>()
            for (i in 0 until folders.size()) {
                folders.getString(i)?.let { set.add(it) }
            }
            set
        } else {
            null
        }
        scanAudioFilesInternal(folderSet, minDurationSec.coerceAtLeast(0), promise)
    }

    private fun scanAudioFilesInternal(
        allowedFolders: Set<String>?,
        minDurationSec: Int,
        promise: Promise,
    ) {
        executor.execute {
            try {
                val results = Arguments.createArray()
                val seenIds = HashSet<Long>()
                val resolver = reactApplicationContext.contentResolver
                val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                val folderColumn = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    MediaStore.Audio.Media.RELATIVE_PATH
                } else {
                    @Suppress("DEPRECATION")
                    MediaStore.Audio.Media.DATA
                }

                val projection = arrayOf(
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.ALBUM,
                    MediaStore.Audio.Media.ALBUM_ID,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.SIZE,
                    MediaStore.Audio.Media.DATE_ADDED,
                    MediaStore.Audio.Media.MIME_TYPE,
                    folderColumn,
                )

                val minDurationMs = minDurationSec * 1000L
                val selection =
                    "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND " +
                        "${MediaStore.Audio.Media.DURATION} > $minDurationMs AND " +
                        "${MediaStore.Audio.Media.SIZE} > 0"

                val sortOrder = "${MediaStore.Audio.Media.DATE_ADDED} DESC"
                val albumArtBaseUri = Uri.parse("content://media/external/audio/albumart")

                resolver.query(collection, projection, selection, null, sortOrder)?.use { cursor ->
                    val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                    val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                    val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                    val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                    val albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
                    val durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                    val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
                    val dateAddedCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED)
                    val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
                    val folderCol = cursor.getColumnIndex(folderColumn)

                    while (cursor.moveToNext()) {
                        val id = cursor.getLong(idCol)
                        if (!seenIds.add(id)) {
                            continue
                        }

                        val mimeType = cursor.getString(mimeCol)?.lowercase() ?: ""
                        if (!isSupportedAudioMime(mimeType)) {
                            continue
                        }

                        if (!allowedFolders.isNullOrEmpty()) {
                            val rawFolder = if (folderCol >= 0) cursor.getString(folderCol) else null
                            val folderPath = normalizeFolderPath(rawFolder)
                            if (!allowedFolders.contains(folderPath)) {
                                continue
                            }
                        }

                        val title = cursor.getString(titleCol)?.trim().orEmpty().ifEmpty { "Unknown Title" }
                        val rawArtist = cursor.getString(artistCol)?.trim().orEmpty()
                        val artist = if (rawArtist.isEmpty() || rawArtist == "<unknown>") {
                            "Unknown Artist"
                        } else {
                            rawArtist
                        }
                        val rawAlbum = cursor.getString(albumCol)?.trim().orEmpty()
                        val album = if (rawAlbum.isEmpty() || rawAlbum == "<unknown>") {
                            "Unknown Album"
                        } else {
                            rawAlbum
                        }

                        val albumId = cursor.getLong(albumIdCol)
                        val durationMs = cursor.getLong(durationCol)
                        val sizeBytes = cursor.getLong(sizeCol)
                        val dateAddedSec = cursor.getLong(dateAddedCol)

                        val contentUri = ContentUris.withAppendedId(collection, id).toString()
                        val artworkUri = if (albumId > 0L) {
                            ContentUris.withAppendedId(albumArtBaseUri, albumId).toString()
                        } else {
                            ""
                        }

                        val item = Arguments.createMap().apply {
                            putString("mediaStoreId", id.toString())
                            putString("title", title)
                            putString("artist", artist)
                            putString("album", album)
                            putDouble("duration", durationMs.toDouble())
                            putString("uri", contentUri)
                            putString("artworkUri", artworkUri)
                            putDouble("size", sizeBytes.toDouble())
                            putDouble("dateAdded", dateAddedSec.toDouble())
                        }
                        results.pushMap(item)
                    }
                }

                promise.resolve(results)
            } catch (sec: SecurityException) {
                promise.reject("PERMISSION_DENIED", "Audio storage permission denied or revoked.", sec)
            } catch (ex: Exception) {
                promise.reject("SCAN_ERROR", ex.message ?: "Failed to scan local audio files.", ex)
            }
        }
    }

    @ReactMethod
    fun shareAudioFile(uriString: String, title: String, promise: Promise) {
        try {
            val uri = Uri.parse(uriString)
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "audio/*"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, title)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(sendIntent, "Share $title").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(chooser)
            promise.resolve(true)
        } catch (ex: Exception) {
            promise.reject("SHARE_ERROR", ex.message ?: "Unable to share audio file.", ex)
        }
    }

    @ReactMethod
    fun setAsRingtone(uriString: String, promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                !Settings.System.canWrite(reactApplicationContext)
            ) {
                val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).apply {
                    data = Uri.parse("package:${reactApplicationContext.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactApplicationContext.startActivity(intent)
                promise.resolve("PERMISSION_REQUIRED")
                return
            }
            val uri = Uri.parse(uriString)
            RingtoneManager.setActualDefaultRingtoneUri(
                reactApplicationContext,
                RingtoneManager.TYPE_RINGTONE,
                uri,
            )
            promise.resolve("GRANTED")
        } catch (ex: Exception) {
            promise.reject("RINGTONE_ERROR", ex.message ?: "Unable to set ringtone.", ex)
        }
    }

    @ReactMethod
    fun exportBackupJson(filename: String, jsonContent: String, promise: Promise) {
        executor.execute {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, filename)
                        put(MediaStore.Downloads.MIME_TYPE, "application/json")
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Isai")
                    }
                    val resolver = reactApplicationContext.contentResolver
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Unable to create backup file in Downloads.")
                    resolver.openOutputStream(uri)?.use { out ->
                        out.write(jsonContent.toByteArray(Charsets.UTF_8))
                    } ?: throw IllegalStateException("Unable to open backup output stream.")
                    promise.resolve("Downloads/Isai/$filename")
                } else {
                    val dir = File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                        "Isai",
                    )
                    if (!dir.exists()) {
                        dir.mkdirs()
                    }
                    val outFile = File(dir, filename)
                    outFile.writeText(jsonContent, Charsets.UTF_8)
                    promise.resolve(outFile.absolutePath)
                }
            } catch (ex: Exception) {
                promise.reject("BACKUP_EXPORT_ERROR", ex.message ?: "Failed to export backup.", ex)
            }
        }
    }

    @ReactMethod
    fun pickBackupJson(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Current activity is unavailable.")
            return
        }
        pendingBackupPromise = promise
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain"))
            }
            activity.startActivityForResult(intent, REQUEST_PICK_BACKUP)
        } catch (ex: Exception) {
            pendingBackupPromise = null
            promise.reject("BACKUP_PICK_ERROR", ex.message ?: "Unable to open file picker.", ex)
        }
    }

    @ReactMethod
    fun pickImageFromGallery(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Current activity is unavailable.")
            return
        }
        pendingImagePromise = promise
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "image/*"
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            activity.startActivityForResult(intent, REQUEST_PICK_IMAGE)
        } catch (ex: Exception) {
            pendingImagePromise = null
            promise.reject("PICK_IMAGE_ERROR", ex.message ?: "Unable to open image picker.", ex)
        }
    }

    @ReactMethod
    fun deleteAudioFile(uriString: String, promise: Promise) {
        executor.execute {
            try {
                val uri = Uri.parse(uriString)
                val deleted = reactApplicationContext.contentResolver.delete(uri, null, null)
                promise.resolve(deleted > 0)
            } catch (sec: SecurityException) {
                val activity = reactApplicationContext.currentActivity
                if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    try {
                        val pendingIntent = MediaStore.createDeleteRequest(
                            reactApplicationContext.contentResolver,
                            listOf(Uri.parse(uriString)),
                        )
                        pendingDeletePromise = promise
                        pendingDeleteUri = Uri.parse(uriString)
                        activity.startIntentSenderForResult(
                            pendingIntent.intentSender,
                            REQUEST_DELETE_AUDIO,
                            null,
                            0,
                            0,
                            0,
                        )
                        return@execute
                    } catch (ex: Exception) {
                        pendingDeletePromise = null
                        pendingDeleteUri = null
                        promise.reject("DELETE_ERROR", ex.message ?: "Failed to request delete.", ex)
                        return@execute
                    }
                } else if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && sec is RecoverableSecurityException) {
                    try {
                        pendingDeletePromise = promise
                        pendingDeleteUri = Uri.parse(uriString)
                        activity.startIntentSenderForResult(
                            sec.userAction.actionIntent.intentSender,
                            REQUEST_DELETE_AUDIO,
                            null,
                            0,
                            0,
                            0,
                        )
                        return@execute
                    } catch (ex: Exception) {
                        pendingDeletePromise = null
                        pendingDeleteUri = null
                        promise.reject("DELETE_ERROR", ex.message ?: "Failed to request delete.", ex)
                        return@execute
                    }
                }
                promise.reject("PERMISSION_DENIED", sec.message ?: "Permission denied to delete file.", sec)
            } catch (ex: Exception) {
                promise.reject("DELETE_ERROR", ex.message ?: "Failed to delete audio file.", ex)
            }
        }
    }

    override fun invalidate() {
        super.invalidate()
        reactApplicationContext.removeActivityEventListener(activityListener)
        executor.shutdown()
    }

    private fun normalizeFolderPath(raw: String?): String {
        if (raw.isNullOrBlank()) {
            return "Root/"
        }
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val normalized = raw.trim().replace('\\', '/')
            if (normalized.endsWith("/")) normalized else "$normalized/"
        } else {
            val file = File(raw)
            val parent = file.parentFile?.name ?: "Root"
            "$parent/"
        }
    }

    private fun isSupportedAudioMime(mimeType: String): Boolean {
        if (mimeType.isEmpty()) {
            return true
        }
        return mimeType.startsWith("audio/") ||
            mimeType == "application/ogg" ||
            mimeType == "application/x-flac"
    }

    @ReactMethod
    fun scheduleSleepTimer(durationMs: Double) {
        val ms = durationMs.toLong().coerceAtLeast(1000L)
        val alarmManager =
            reactApplicationContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
                ?: return
        val intent = Intent(reactApplicationContext, SleepTimerReceiver::class.java)
        val pending = PendingIntent.getBroadcast(
            reactApplicationContext,
            4201,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        SleepTimerBridge.onExpired = {
            if (reactApplicationContext.hasActiveReactInstance()) {
                reactApplicationContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("SleepTimerExpired", null)
            }
        }
        alarmManager.setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + ms,
            pending,
        )
    }

    @ReactMethod
    fun cancelSleepTimer() {
        val alarmManager =
            reactApplicationContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
                ?: return
        val intent = Intent(reactApplicationContext, SleepTimerReceiver::class.java)
        val pending = PendingIntent.getBroadcast(
            reactApplicationContext,
            4201,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarmManager.cancel(pending)
    }

    @ReactMethod
    fun updateWidget(title: String, artist: String, isPlaying: Boolean, artworkUri: String?) {
        IsaiWidgetProvider.isAppProcessAlive = true
        IsaiWidgetProvider.saveAndUpdate(
            reactApplicationContext,
            title.ifBlank { "Isai Music" },
            artist.ifBlank { "Tap Play or ask Nancy" },
            isPlaying,
            artworkUri ?: "",
        )
    }

    @ReactMethod
    fun extractArtworkColor(uriString: String, promise: Promise) {
        executor.execute {
            try {
                if (uriString.isBlank()) {
                    promise.resolve(null)
                    return@execute
                }
                val uri = Uri.parse(uriString)
                val optsBounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                reactApplicationContext.contentResolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, optsBounds)
                }
                val maxDim = maxOf(optsBounds.outWidth, optsBounds.outHeight)
                val sampleSize = if (maxDim > 32) maxDim / 32 else 1
                val opts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
                val bmp = reactApplicationContext.contentResolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, opts)
                }
                if (bmp == null) {
                    promise.resolve(null)
                    return@execute
                }

                var bestScore = -1f
                var bestColor = Color.rgb(216, 181, 106)
                val hsv = FloatArray(3)
                for (y in 0 until bmp.height step 2) {
                    for (x in 0 until bmp.width step 2) {
                        val pixel = bmp.getPixel(x, y)
                        if (Color.alpha(pixel) < 128) continue
                        Color.colorToHSV(pixel, hsv)
                        val s = hsv[1]
                        val v = hsv[2]
                        if (v < 0.18f) continue
                        val score = s * 1.8f + v * 0.6f
                        if (score > bestScore) {
                            bestScore = score
                            bestColor = pixel
                        }
                    }
                }
                bmp.recycle()

                if (bestScore < 0f) {
                    promise.resolve(null)
                    return@execute
                }

                // Ensure accent is bright enough for dark AMOLED background
                Color.colorToHSV(bestColor, hsv)
                hsv[1] = hsv[1].coerceIn(0.45f, 0.85f)
                hsv[2] = hsv[2].coerceIn(0.72f, 0.94f)
                val adjusted = Color.HSVToColor(hsv)
                val hex = String.format("#%06X", 0xFFFFFF and adjusted)
                promise.resolve(hex)
            } catch (_: Exception) {
                promise.resolve(null)
            }
        }
    }

    @ReactMethod
    fun readLocalLrcForAudio(uriString: String, title: String, promise: Promise) {
        executor.execute {
            try {
                val candidates = mutableListOf<File>()
                if (uriString.startsWith("content://")) {
                    val uri = Uri.parse(uriString)
                    val proj = arrayOf(MediaStore.Audio.Media.DATA)
                    reactApplicationContext.contentResolver.query(uri, proj, null, null, null)
                        ?.use { cursor ->
                            if (cursor.moveToFirst()) {
                                val dataIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
                                if (dataIdx >= 0) {
                                    val audioPath = cursor.getString(dataIdx)
                                    if (!audioPath.isNullOrBlank()) {
                                        val audioFile = File(audioPath)
                                        val base = audioFile.nameWithoutExtension
                                        audioFile.parentFile?.let { parent ->
                                            candidates.add(File(parent, "$base.lrc"))
                                            candidates.add(File(parent, "$base.lyr"))
                                        }
                                    }
                                }
                            }
                        }
                } else if (uriString.startsWith("file://")) {
                    val audioFile = File(Uri.parse(uriString).path ?: "")
                    val base = audioFile.nameWithoutExtension
                    audioFile.parentFile?.let { parent ->
                        candidates.add(File(parent, "$base.lrc"))
                        candidates.add(File(parent, "$base.lyr"))
                    }
                }

                val safeTitle = title.replace(Regex("[\\\\/:*?\"<>|]"), "").trim()
                if (safeTitle.isNotEmpty()) {
                    val musicDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC)
                    val dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    candidates.add(File(File(musicDir, "Lyrics"), "$safeTitle.lrc"))
                    candidates.add(File(dlDir, "$safeTitle.lrc"))
                }

                for (file in candidates) {
                    if (file.exists() && file.isFile && file.canRead() && file.length() in 1..200_000) {
                        promise.resolve(file.readText(Charsets.UTF_8))
                        return@execute
                    }
                }
                promise.resolve(null)
            } catch (_: Exception) {
                promise.resolve(null)
            }
        }
    }
}
