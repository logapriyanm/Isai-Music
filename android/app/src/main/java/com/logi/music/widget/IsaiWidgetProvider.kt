package com.logi.music.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.media.AudioManager
import android.net.Uri
import android.os.SystemClock
import android.view.KeyEvent
import android.widget.RemoteViews
import com.logi.music.MainActivity
import com.logi.music.R

class IsaiWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_PLAY_PAUSE = "com.logi.music.widget.ACTION_PLAY_PAUSE"
        const val ACTION_NEXT = "com.logi.music.widget.ACTION_NEXT"
        const val ACTION_PREVIOUS = "com.logi.music.widget.ACTION_PREVIOUS"
        const val EXTRA_LAUNCH_VOICE = "launch_voice"
        const val EXTRA_WIDGET_PLAY = "widget_play"

        @Volatile
        var isAppProcessAlive: Boolean = false

        private const val PREFS_NAME = "isai_widget_prefs"
        private const val KEY_TITLE = "title"
        private const val KEY_ARTIST = "artist"
        private const val KEY_PLAYING = "isPlaying"
        private const val KEY_ARTWORK = "artworkUri"
        private const val KEY_VOICE_ACTIVE = "isVoiceActive"

        fun setVoiceActive(context: Context, active: Boolean) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_VOICE_ACTIVE, active)
                .apply()

            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, IsaiWidgetProvider::class.java),
            )
            if (ids.isNotEmpty()) {
                for (id in ids) {
                    updateAppWidget(context, manager, id)
                }
            }
        }

        fun saveAndUpdate(
            context: Context,
            title: String,
            artist: String,
            isPlaying: Boolean,
            artworkUri: String = "",
        ) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_TITLE, title)
                .putString(KEY_ARTIST, artist)
                .putBoolean(KEY_PLAYING, isPlaying)
                .putString(KEY_ARTWORK, artworkUri)
                .apply()

            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, IsaiWidgetProvider::class.java),
            )
            if (ids.isNotEmpty()) {
                for (id in ids) {
                    updateAppWidget(context, manager, id)
                }
            }
        }

        private fun extractDominantColor(bmp: Bitmap): Int? {
            var bestScore = -1f
            var bestColor = Color.rgb(22, 22, 31)
            val hsv = FloatArray(3)
            for (y in 0 until bmp.height step 3) {
                for (x in 0 until bmp.width step 3) {
                    val pixel = bmp.getPixel(x, y)
                    if (Color.alpha(pixel) < 128) continue
                    Color.colorToHSV(pixel, hsv)
                    if (hsv[2] < 0.15f) continue
                    val score = hsv[1] * 1.6f + hsv[2] * 0.5f
                    if (score > bestScore) {
                        bestScore = score
                        bestColor = pixel
                    }
                }
            }
            return if (bestScore >= 0f) bestColor else null
        }

        private fun createDynamicBgBitmap(dominantColor: Int?): Bitmap {
            val w = 240
            val h = 48
            val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(out)

            val hsv = FloatArray(3)
            val startColor: Int
            val endColor: Int
            if (dominantColor != null) {
                Color.colorToHSV(dominantColor, hsv)
                hsv[1] = hsv[1].coerceIn(0.35f, 0.85f)
                hsv[2] = hsv[2].coerceIn(0.28f, 0.52f)
                val base = Color.HSVToColor(230, hsv)
                hsv[2] = (hsv[2] * 0.55f).coerceAtLeast(0.14f)
                val dark = Color.HSVToColor(225, hsv)
                startColor = base
                endColor = dark
            } else {
                startColor = Color.argb(217, 20, 20, 24)
                endColor = Color.argb(217, 20, 20, 24)
            }

            val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f,
                    0f,
                    w.toFloat(),
                    h.toFloat(),
                    startColor,
                    endColor,
                    Shader.TileMode.CLAMP,
                )
            }
            val rect = RectF(0.5f, 0.5f, w - 0.5f, h - 0.5f)
            canvas.drawRoundRect(rect, 14f, 14f, fillPaint)

            val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 1f
                color = Color.argb(55, 255, 255, 255)
            }
            canvas.drawRoundRect(rect, 14f, 14f, strokePaint)
            return out
        }

        private fun createDynamicMicBgBitmap(
            dominantColor: Int?,
            isVoiceActive: Boolean,
        ): Bitmap {
            val size = 64
            val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(out)

            val hsv = FloatArray(3)
            val startColor: Int
            val endColor: Int
            if (isVoiceActive) {
                startColor = Color.rgb(16, 210, 140)
                endColor = Color.rgb(5, 150, 105)
            } else if (dominantColor != null) {
                Color.colorToHSV(dominantColor, hsv)
                hsv[1] = hsv[1].coerceIn(0.45f, 0.92f)
                hsv[2] = hsv[2].coerceIn(0.36f, 0.58f)
                startColor = Color.HSVToColor(245, hsv)
                hsv[2] = (hsv[2] * 0.65f).coerceAtLeast(0.18f)
                endColor = Color.HSVToColor(245, hsv)
            } else {
                startColor = Color.rgb(212, 175, 55)
                endColor = Color.rgb(168, 128, 28)
            }

            val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f,
                    0f,
                    size.toFloat(),
                    size.toFloat(),
                    startColor,
                    endColor,
                    Shader.TileMode.CLAMP,
                )
            }
            val radius = size / 2f - 2f
            canvas.drawCircle(size / 2f, size / 2f, radius, fillPaint)

            val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = if (isVoiceActive) 3.5f else 1.5f
                color = if (isVoiceActive) {
                    Color.argb(235, 167, 243, 208)
                } else {
                    Color.argb(90, 255, 255, 255)
                }
            }
            canvas.drawCircle(size / 2f, size / 2f, radius, strokePaint)
            return out
        }

        private fun loadRoundedArtworkAndColor(
            context: Context,
            uriString: String,
        ): Pair<Bitmap?, Int?> {
            if (uriString.isBlank()) return null to null
            return try {
                val uri = Uri.parse(uriString)
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                context.contentResolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, bounds)
                }
                val maxDim = maxOf(bounds.outWidth, bounds.outHeight)
                val sample = if (maxDim > 128) maxDim / 96 else 1
                val opts = BitmapFactory.Options().apply { inSampleSize = maxOf(1, sample) }
                val raw = context.contentResolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, opts)
                } ?: return null to null

                val dominant = extractDominantColor(raw)
                val size = 96
                val scaled = Bitmap.createScaledBitmap(raw, size, size, true)
                if (scaled !== raw) raw.recycle()

                val output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(output)
                val paint = Paint(Paint.ANTI_ALIAS_FLAG)
                val rect = Rect(0, 0, size, size)
                val rectF = RectF(rect)
                canvas.drawARGB(0, 0, 0, 0)
                canvas.drawRoundRect(rectF, 18f, 18f, paint)
                paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
                canvas.drawBitmap(scaled, rect, rect, paint)
                scaled.recycle()
                output to dominant
            } catch (_: Exception) {
                null to null
            }
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val title = prefs.getString(KEY_TITLE, "Isai Music") ?: "Isai Music"
            val artist = prefs.getString(KEY_ARTIST, "Tap Play or Nancy")
                ?: "Tap Play or Nancy"
            val isPlaying = prefs.getBoolean(KEY_PLAYING, false)
            val artworkUri = prefs.getString(KEY_ARTWORK, "") ?: ""
            val isVoiceActive = prefs.getBoolean(KEY_VOICE_ACTIVE, false)

            val views = RemoteViews(context.packageName, R.layout.isai_widget)
            views.setTextViewText(R.id.widget_title, title)
            views.setTextViewText(R.id.widget_artist, artist)
            views.setImageViewResource(
                R.id.widget_btn_play_pause,
                if (isPlaying) {
                    android.R.drawable.ic_media_pause
                } else {
                    android.R.drawable.ic_media_play
                },
            )

            val (artBmp, dominantColor) = loadRoundedArtworkAndColor(context, artworkUri)
            if (artBmp != null) {
                views.setImageViewBitmap(R.id.widget_artwork, artBmp)
            } else {
                views.setImageViewResource(R.id.widget_artwork, R.mipmap.ic_launcher_round)
            }
            views.setImageViewBitmap(
                R.id.widget_island_bg_image,
                createDynamicBgBitmap(dominantColor),
            )
            views.setImageViewBitmap(
                R.id.widget_mic_bg_image,
                createDynamicMicBgBitmap(dominantColor, isVoiceActive),
            )

            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val openAppPending = PendingIntent.getActivity(
                context,
                100,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_meta, openAppPending)
            views.setOnClickPendingIntent(R.id.widget_artwork, openAppPending)

            val playPauseIntent = Intent(context, IsaiWidgetProvider::class.java).apply {
                action = ACTION_PLAY_PAUSE
            }
            val playPausePending = PendingIntent.getBroadcast(
                context,
                101,
                playPauseIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_btn_play_pause, playPausePending)

            val nextIntent = Intent(context, IsaiWidgetProvider::class.java).apply {
                action = ACTION_NEXT
            }
            val nextPending = PendingIntent.getBroadcast(
                context,
                102,
                nextIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_btn_next, nextPending)

            val prevIntent = Intent(context, IsaiWidgetProvider::class.java).apply {
                action = ACTION_PREVIOUS
            }
            val prevPending = PendingIntent.getBroadcast(
                context,
                104,
                prevIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_btn_prev, prevPending)

            val micIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra(EXTRA_LAUNCH_VOICE, true)
            }
            val micPending = PendingIntent.getActivity(
                context,
                103,
                micIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_btn_mic, micPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        for (id in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, id)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_PLAY_PAUSE -> {
                if (!isAppProcessAlive) {
                    val launchIntent = Intent(context, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                        putExtra(EXTRA_WIDGET_PLAY, true)
                    }
                    context.startActivity(launchIntent)
                } else {
                    dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
                }
            }
            ACTION_NEXT -> dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_NEXT)
            ACTION_PREVIOUS -> dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_PREVIOUS)
        }
    }

    private fun dispatchMediaKey(context: Context, keyCode: Int) {
        val audioManager =
            context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val now = SystemClock.uptimeMillis()
        audioManager.dispatchMediaKeyEvent(
            KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0),
        )
        audioManager.dispatchMediaKeyEvent(
            KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0),
        )
    }
}
