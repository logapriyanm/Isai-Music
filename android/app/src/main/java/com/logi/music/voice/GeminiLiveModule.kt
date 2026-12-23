package com.logi.music.voice

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class GeminiLiveModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val LIVE_MODEL = "models/gemini-4-live"
        private const val VOICE_NAME = "Fola"
        private const val INPUT_SAMPLE_RATE = 16000
        private const val OUTPUT_SAMPLE_RATE = 24000
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .writeTimeout(12, TimeUnit.SECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeSocket: WebSocket? = null
    private var audioRecord: AudioRecord? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var audioTrack: AudioTrack? = null
    private var micThread: Thread? = null
    private val isCapturingMic = AtomicBoolean(false)
    private val isTurnActive = AtomicBoolean(false)
    private var turnTimeoutRunnable: Runnable? = null

    override fun getName(): String = "GeminiLive"

    private fun buildWsUrl(apiKey: String): String {
        val encoded = java.net.URLEncoder.encode(apiKey.trim(), "UTF-8")
        return "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=$encoded"
    }

    private fun emit(eventName: String, params: WritableMap) {
        if (!reactContext.hasActiveReactInstance()) {
            return
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {}

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {}

    @ReactMethod
    fun testConnection(apiKey: String, promise: Promise) {
        val cleanKey = apiKey.trim()
        if (cleanKey.isEmpty()) {
            promise.resolve(Arguments.createMap().apply {
                putBoolean("ok", false)
                putString("error", "API key is empty.")
            })
            return
        }

        val settled = AtomicBoolean(false)
        var socketRef: WebSocket? = null

        val timeoutRunnable = Runnable {
            if (settled.compareAndSet(false, true)) {
                try {
                    socketRef?.close(1000, "timeout")
                } catch (_: Exception) {
                }
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("error", "Live WebSocket timed out (12s).")
                })
            }
        }
        mainHandler.postDelayed(timeoutRunnable, 12_000L)

        val request = Request.Builder().url(buildWsUrl(cleanKey)).build()
        socketRef = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val setup = JSONObject().put(
                    "setup",
                    JSONObject()
                        .put("model", LIVE_MODEL)
                        .put(
                            "generationConfig",
                            JSONObject()
                                .put("responseModalities", JSONArray().put("AUDIO"))
                                .put(
                                    "thinkingConfig",
                                    JSONObject().put("thinkingLevel", "MINIMAL"),
                                )
                                .put(
                                    "speechConfig",
                                    JSONObject().put(
                                        "voiceConfig",
                                        JSONObject().put(
                                            "prebuiltVoiceConfig",
                                            JSONObject().put("voiceName", VOICE_NAME),
                                        ),
                                    ),
                                ),
                        ),
                )
                webSocket.send(setup.toString())
            }

            private fun handlePayload(rawText: String, webSocket: WebSocket) {
                try {
                    val json = JSONObject(rawText)
                    if (json.has("setupComplete")) {
                        if (settled.compareAndSet(false, true)) {
                            mainHandler.removeCallbacks(timeoutRunnable)
                            webSocket.close(1000, "test_ok")
                            promise.resolve(Arguments.createMap().apply {
                                putBoolean("ok", true)
                                putString("model", "$LIVE_MODEL ($VOICE_NAME)")
                            })
                        }
                    } else if (json.has("error")) {
                        val errMsg = json.optJSONObject("error")?.optString("message")
                            ?: rawText
                        if (settled.compareAndSet(false, true)) {
                            mainHandler.removeCallbacks(timeoutRunnable)
                            webSocket.close(1000, "error")
                            promise.resolve(Arguments.createMap().apply {
                                putBoolean("ok", false)
                                putString("error", errMsg)
                            })
                        }
                    }
                } catch (_: Exception) {
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handlePayload(text, webSocket)
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                handlePayload(bytes.utf8(), webSocket)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (settled.compareAndSet(false, true)) {
                    mainHandler.removeCallbacks(timeoutRunnable)
                    val code = response?.code
                    val msg = t.message ?: "WebSocket connection failed"
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ok", false)
                        putString("error", if (code != null) "HTTP $code: $msg" else msg)
                    })
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (settled.compareAndSet(false, true)) {
                    mainHandler.removeCallbacks(timeoutRunnable)
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ok", false)
                        putString(
                            "error",
                            if (reason.isNotBlank()) "Closed ($code): $reason" else "Closed ($code)",
                        )
                    })
                }
            }
        })
    }

    @ReactMethod
    fun startLiveTurn(
        apiKey: String,
        systemPrompt: String,
        startDelayMs: Int,
        promise: Promise,
    ) {
        val hasMic = ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) {
            promise.reject("PERMISSION_DENIED", "RECORD_AUDIO permission is required.")
            return
        }

        val cleanKey = apiKey.trim()
        if (cleanKey.isEmpty()) {
            promise.reject("MISSING_KEY", "Gemini API key is empty.")
            return
        }

        stopLiveTurnInternal()

        val launch = Runnable {
            beginLiveTurn(cleanKey, systemPrompt, promise)
        }
        val delay = startDelayMs.toLong().coerceIn(0L, 1500L)
        if (delay > 0L) {
            mainHandler.postDelayed(launch, delay)
        } else {
            launch.run()
        }
    }

    private fun beginLiveTurn(cleanKey: String, systemPrompt: String, promise: Promise) {
        isTurnActive.set(true)
        var toolReceived = false
        var playedAudioBytes = 0L
        var audioStartMs = 0L
        val promiseSettled = AtomicBoolean(false)
        val isSetupComplete = AtomicBoolean(false)
        val pendingAudioChunks = ArrayDeque<String>()
        val audioQueueLock = Any()

        // Start mic buffering immediately so the user's very first words after "Hey Nancy" are never lost
        startMicStreaming(
            isSetupComplete = isSetupComplete,
            pendingAudioChunks = pendingAudioChunks,
            audioQueueLock = audioQueueLock,
        )

        val timeoutRunnable = Runnable {
            if (isTurnActive.get()) {
                stopLiveTurnInternal()
                if (!toolReceived) {
                    emit("GeminiLiveError", Arguments.createMap().apply {
                        putString("code", "LIVE_TIMEOUT")
                        putString("message", "Gemini Live timed out.")
                    })
                } else {
                    emit("GeminiLiveTurnDone", Arguments.createMap().apply {
                        putBoolean("spokeAudio", playedAudioBytes > 0)
                    })
                }
            }
        }
        val setupTimeoutRunnable = Runnable {
            if (isTurnActive.get() && promiseSettled.compareAndSet(false, true)) {
                stopLiveTurnInternal()
                promise.reject("LIVE_SETUP_TIMEOUT", "Live WebSocket setup timed out.")
            }
        }
        turnTimeoutRunnable = timeoutRunnable
        mainHandler.postDelayed(setupTimeoutRunnable, 5_500L)
        mainHandler.postDelayed(timeoutRunnable, 28_000L)

        val request = Request.Builder().url(buildWsUrl(cleanKey)).build()
        activeSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val setupPayload = buildSetupJson(systemPrompt)
                webSocket.send(setupPayload.toString())
            }

            private fun refreshTurnTimeout() {
                mainHandler.removeCallbacks(timeoutRunnable)
                mainHandler.postDelayed(timeoutRunnable, 28_000L)
            }

            private fun handleServerText(rawText: String, webSocket: WebSocket) {
                if (!isTurnActive.get()) return
                try {
                    val json = JSONObject(rawText)
                    if (json.has("setupComplete")) {
                        mainHandler.removeCallbacks(setupTimeoutRunnable)
                        if (promiseSettled.compareAndSet(false, true)) {
                            promise.resolve(true)
                        }
                        emit("GeminiLiveStatus", Arguments.createMap().apply {
                            putString("status", "listening")
                        })
                        synchronized(audioQueueLock) {
                            while (pendingAudioChunks.isNotEmpty()) {
                                webSocket.send(pendingAudioChunks.removeFirst())
                            }
                            isSetupComplete.set(true)
                        }
                        return
                    }

                    if (json.has("error")) {
                        val errMsg = json.optJSONObject("error")?.optString("message")
                            ?: rawText
                        Log.e("GeminiLive", "Server error: $errMsg")
                        if (!toolReceived && isTurnActive.get()) {
                            stopLiveTurnInternal()
                            emit("GeminiLiveError", Arguments.createMap().apply {
                                putString("code", "LIVE_SERVER_ERROR")
                                putString("message", errMsg)
                            })
                        }
                        return
                    }

                    if (json.has("toolCall")) {
                        refreshTurnTimeout()
                        val calls = json.optJSONObject("toolCall")?.optJSONArray("functionCalls")
                        if (calls != null && calls.length() > 0) {
                            toolReceived = true
                            val responses = JSONArray()
                            for (i in 0 until calls.length()) {
                                val call = calls.getJSONObject(i)
                                val callId = call.optString("id", "call-${i + 1}")
                                val callName = call.optString("name", "music_action")
                                val args = call.optJSONObject("args") ?: JSONObject()
                                Log.d("GeminiLive", "ToolCall[$i]: $callName args=$args")

                                val actionsArray = args.optJSONArray("actions")
                                if (actionsArray != null && actionsArray.length() > 0) {
                                    for (j in 0 until actionsArray.length()) {
                                        val actionObj = actionsArray.optJSONObject(j) ?: continue
                                        emitToolCallAction(actionObj)
                                    }
                                } else {
                                    emitToolCallAction(args)
                                }

                                responses.put(
                                    JSONObject()
                                        .put("id", callId)
                                        .put("name", callName)
                                        .put(
                                            "response",
                                            JSONObject().put("result", "ok"),
                                        ),
                                )
                            }

                            val toolResp = JSONObject().put(
                                "toolResponse",
                                JSONObject().put("functionResponses", responses),
                            )
                            webSocket.send(toolResp.toString())
                        }
                    }

                    val sc = json.optJSONObject("serverContent") ?: return
                    refreshTurnTimeout()
                    if (sc.optBoolean("interrupted", false)) {
                        try {
                            audioTrack?.pause()
                            audioTrack?.flush()
                            audioTrack?.play()
                        } catch (_: Exception) {
                        }
                    }
                    val inTrans = sc.optJSONObject("inputTranscription")?.optString("text")
                    if (!inTrans.isNullOrEmpty()) {
                        emit("GeminiLiveInputTranscript", Arguments.createMap().apply {
                            putString("text", inTrans)
                        })
                    }
                    val outTrans = sc.optJSONObject("outputTranscription")?.optString("text")
                    if (!outTrans.isNullOrEmpty()) {
                        emit("GeminiLiveOutputTranscript", Arguments.createMap().apply {
                            putString("text", outTrans)
                        })
                    }

                    val parts = sc.optJSONObject("modelTurn")?.optJSONArray("parts")
                    if (parts != null) {
                        for (i in 0 until parts.length()) {
                            val part = parts.optJSONObject(i) ?: continue
                            val inlineData = part.optJSONObject("inlineData") ?: continue
                            val mime = inlineData.optString("mimeType", "")
                            val b64 = inlineData.optString("data", "")
                            if (mime.startsWith("audio/") && b64.isNotEmpty()) {
                                // Stop mic streaming once Fola starts speaking so speaker output
                                // cannot trigger false barge-in ("interrupted") and cut her off.
                                if (isCapturingMic.get()) {
                                    stopMicStreaming()
                                }
                                val pcm = Base64.decode(b64, Base64.DEFAULT)
                                if (pcm.isNotEmpty()) {
                                    if (audioStartMs == 0L) {
                                        audioStartMs = System.currentTimeMillis()
                                    }
                                    writeOutputAudio(pcm)
                                    playedAudioBytes += pcm.size.toLong()
                                }
                            }
                        }
                    }

                    if (sc.optBoolean("turnComplete", false)) {
                        mainHandler.removeCallbacks(timeoutRunnable)
                        val totalFrames = playedAudioBytes / 2L
                        val totalDurationMs =
                            (playedAudioBytes * 1000L) / (OUTPUT_SAMPLE_RATE * 2L)
                        val elapsedMs = if (audioStartMs > 0L) {
                            System.currentTimeMillis() - audioStartMs
                        } else {
                            0L
                        }
                        val minWaitMs = if (playedAudioBytes > 0L) {
                            (totalDurationMs - elapsedMs + 350L).coerceIn(250L, 14_000L)
                        } else {
                            100L
                        }
                        val finishTurn = {
                            stopLiveTurnInternal()
                            emit("GeminiLiveTurnDone", Arguments.createMap().apply {
                                putBoolean("spokeAudio", playedAudioBytes > 0)
                            })
                        }
                        if (playedAudioBytes <= 0L) {
                            mainHandler.postDelayed({ finishTurn() }, 100L)
                        } else {
                            val deadlineMs = System.currentTimeMillis() + minWaitMs + 1500L
                            val pollDrain = object : Runnable {
                                override fun run() {
                                    if (!isTurnActive.get()) return
                                    val head = audioTrack?.playbackHeadPosition?.toLong() ?: totalFrames
                                    val now = System.currentTimeMillis()
                                    if ((head >= totalFrames && now >= audioStartMs + totalDurationMs) || now >= deadlineMs) {
                                        finishTurn()
                                    } else {
                                        mainHandler.postDelayed(this, 120L)
                                    }
                                }
                            }
                            mainHandler.postDelayed(pollDrain, minOf(minWaitMs, 250L))
                        }
                    }
                } catch (_: Exception) {
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handleServerText(text, webSocket)
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                handleServerText(bytes.utf8(), webSocket)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                mainHandler.removeCallbacks(setupTimeoutRunnable)
                if (promiseSettled.compareAndSet(false, true)) {
                    promise.reject("LIVE_CONNECT_FAILED", t.message ?: "Live connection failed")
                } else if (isTurnActive.get()) {
                    emit("GeminiLiveError", Arguments.createMap().apply {
                        putString("code", "LIVE_ERROR")
                        putString("message", t.message ?: "Gemini Live connection error.")
                    })
                }
                stopLiveTurnInternal()
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                mainHandler.removeCallbacks(setupTimeoutRunnable)
                if (promiseSettled.compareAndSet(false, true)) {
                    promise.reject("LIVE_CLOSED", reason.ifBlank { "Closed ($code)" })
                } else if (isTurnActive.get()) {
                    emit("GeminiLiveError", Arguments.createMap().apply {
                        putString("code", "LIVE_CLOSED")
                        putString("message", reason.ifBlank { "Closed ($code)" })
                    })
                }
                stopLiveTurnInternal()
            }
        })
    }

    private fun emitToolCallAction(obj: JSONObject) {
        emit("GeminiLiveToolCall", Arguments.createMap().apply {
            putString("intent", obj.optString("intent", "UNKNOWN"))
            putString("entity", obj.optString("entity", ""))
            putString(
                "playbackModifier",
                obj.optString("playbackModifier", ""),
            )
            putString("actor", obj.optString("actor", ""))
            putString("musicDirector", obj.optString("musicDirector", ""))
            putString("decade", obj.optString("decade", ""))
            putString("mood", obj.optString("mood", ""))
            if (obj.has("timerMinutes") && !obj.isNull("timerMinutes")) {
                putInt("timerMinutes", obj.optInt("timerMinutes", 0))
            }
            if (obj.has("volumeLevel") && !obj.isNull("volumeLevel")) {
                putInt("volumeLevel", obj.optInt("volumeLevel", -1))
            }
            if (obj.has("seekSeconds") && !obj.isNull("seekSeconds")) {
                putDouble("seekSeconds", obj.optDouble("seekSeconds", 0.0))
            }
            if (obj.has("playbackRate") && !obj.isNull("playbackRate")) {
                putDouble("playbackRate", obj.optDouble("playbackRate", 1.0))
            }
        })
    }

    private fun buildSetupJson(systemPrompt: String): JSONObject {
        val actionProps = JSONObject()
            .put(
                "intent",
                JSONObject()
                    .put("type", "STRING")
                    .put(
                        "description",
                        "One of: PLAY_PLAYLIST, PLAY_SONG, PLAY_ARTIST, PLAY_ACTOR, PLAY_DECADE, PLAY_FILTERED, VOICE_ROUTINE, PLAY_ALBUM, PLAY_FAVORITES, PLAY_SIMILAR, PLAY_RECENTLY_ADDED, PAUSE, RESUME, STOP, NEXT, PREVIOUS, REPLAY, SHUFFLE, REPEAT_ONE, REPEAT_ALL, SLEEP_TIMER, SLEEP_AFTER_SONG, SET_VOLUME, VOLUME_UP, VOLUME_DOWN, ADD_FAVORITE, REMOVE_FAVORITE, ADD_TO_PLAYLIST, REMOVE_FROM_PLAYLIST, CREATE_PLAYLIST, PLAY_NEXT, ADD_TO_QUEUE, CLEAR_QUEUE, READ_QUEUE, REMOVE_FROM_QUEUE, SEEK_RELATIVE, SEEK_TO, SET_SPEED, CURRENT_SONG, UNKNOWN",
                    ),
            )
            .put(
                "entity",
                JSONObject()
                    .put("type", "STRING")
                    .put("description", "Playlist name, song title, artist/actor name, album name, or routine ('good_night' / 'good_morning')"),
            )
            .put(
                "playbackModifier",
                JSONObject()
                    .put("type", "STRING")
                    .put("description", "shuffle, loop, or queue (if user asks to queue matching songs)"),
            )
            .put(
                "actor",
                JSONObject()
                    .put("type", "STRING")
                    .put("description", "Actor/hero filter for PLAY_FILTERED"),
            )
            .put(
                "musicDirector",
                JSONObject()
                    .put("type", "STRING")
                    .put("description", "Music director/composer filter for PLAY_FILTERED (e.g. Ilaiyaraaja, Yuvan, Anirudh)"),
            )
            .put(
                "decade",
                JSONObject()
                    .put("type", "STRING")
                    .put("description", "Decade filter for PLAY_FILTERED (e.g. 80s, 90s, 2000s, 2010s, 2020s)"),
            )
            .put(
                "mood",
                JSONObject()
                    .put("type", "STRING")
                    .put("description", "Mood/style filter for PLAY_FILTERED (e.g. melody, mass, sad)"),
            )
            .put(
                "timerMinutes",
                JSONObject()
                    .put("type", "NUMBER")
                    .put("description", "Sleep timer minutes if requested"),
            )
            .put(
                "volumeLevel",
                JSONObject()
                    .put("type", "NUMBER")
                    .put("description", "Volume percentage 0 to 100 for SET_VOLUME"),
            )
            .put(
                "seekSeconds",
                JSONObject()
                    .put("type", "NUMBER")
                    .put("description", "Seconds offset (+/-) for SEEK_RELATIVE, or target timestamp in seconds for SEEK_TO"),
            )
            .put(
                "playbackRate",
                JSONObject()
                    .put("type", "NUMBER")
                    .put("description", "Playback speed rate (0.5 to 2.0, e.g. 0.85, 1.0, 1.25) for SET_SPEED"),
            )

        val props = JSONObject(actionProps.toString())
            .put(
                "actions",
                JSONObject()
                    .put("type", "ARRAY")
                    .put(
                        "description",
                        "Optional ordered list of multiple actions when user gives a compound command like 'play Melody in shuffle and set sleep timer 30 minutes'.",
                    )
                    .put(
                        "items",
                        JSONObject()
                            .put("type", "OBJECT")
                            .put("properties", actionProps)
                            .put("required", JSONArray().put("intent")),
                    ),
            )

        val fn = JSONObject()
            .put("name", "music_action")
            .put("description", "Execute one or more music player or playlist commands.")
            .put(
                "parameters",
                JSONObject()
                    .put("type", "OBJECT")
                    .put("properties", props)
                    .put("required", JSONArray().put("intent")),
            )

        val genConfig = JSONObject()
            .put("responseModalities", JSONArray().put("AUDIO"))
            .put("thinkingConfig", JSONObject().put("thinkingLevel", "MINIMAL"))
            .put(
                "speechConfig",
                JSONObject().put(
                    "voiceConfig",
                    JSONObject().put(
                        "prebuiltVoiceConfig",
                        JSONObject().put("voiceName", VOICE_NAME),
                    ),
                ),
            )

        val vadConfig = JSONObject().put(
            "automaticActivityDetection",
            JSONObject()
                .put("startOfSpeechSensitivity", "START_SENSITIVITY_HIGH")
                .put("endOfSpeechSensitivity", "END_SENSITIVITY_LOW")
                .put("prefixPaddingMs", 200)
                .put("silenceDurationMs", 950),
        )

        return JSONObject().put(
            "setup",
            JSONObject()
                .put("model", LIVE_MODEL)
                .put("generationConfig", genConfig)
                .put("realtimeInputConfig", vadConfig)
                .put("inputAudioTranscription", JSONObject())
                .put("outputAudioTranscription", JSONObject())
                .put(
                    "systemInstruction",
                    JSONObject().put(
                        "parts",
                        JSONArray().put(JSONObject().put("text", systemPrompt)),
                    ),
                )
                .put(
                    "tools",
                    JSONArray().put(
                        JSONObject().put("functionDeclarations", JSONArray().put(fn)),
                    ),
                ),
        )
    }

    private fun startMicStreaming(
        isSetupComplete: AtomicBoolean,
        pendingAudioChunks: ArrayDeque<String>,
        audioQueueLock: Any,
    ) {
        if (isCapturingMic.getAndSet(true)) return
        micThread = Thread {
            try {
                val minBuf = AudioRecord.getMinBufferSize(
                    INPUT_SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                )
                val bufSize = maxOf(minBuf * 2, 4096)
                var rec = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    INPUT_SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufSize,
                )
                if (rec.state != AudioRecord.STATE_INITIALIZED) {
                    rec.release()
                    Thread.sleep(150)
                    rec = AudioRecord(
                        MediaRecorder.AudioSource.VOICE_RECOGNITION,
                        INPUT_SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufSize,
                    )
                }
                if (rec.state != AudioRecord.STATE_INITIALIZED) {
                    Log.e("GeminiLive", "AudioRecord failed to initialize")
                    rec.release()
                    emit("GeminiLiveError", Arguments.createMap().apply {
                        putString("error", "Microphone busy; please try again.")
                    })
                    stopLiveTurnInternal()
                    return@Thread
                }
                audioRecord = rec
                if (AcousticEchoCanceler.isAvailable()) {
                    try {
                        echoCanceler = AcousticEchoCanceler.create(rec.audioSessionId)?.apply {
                            enabled = true
                        }
                    } catch (_: Exception) {
                    }
                }
                rec.startRecording()
                emit("GeminiLiveStatus", Arguments.createMap().apply {
                    putString("status", "listening")
                })
                val readBuf = ByteArray(2048)
                while (isCapturingMic.get() && isTurnActive.get()) {
                    val read = rec.read(readBuf, 0, readBuf.size)
                    if (read > 0) {
                        val b64 = Base64.encodeToString(readBuf, 0, read, Base64.NO_WRAP)
                        val chunkMsg = JSONObject().put(
                            "realtimeInput",
                            JSONObject().put(
                                "audio",
                                JSONObject()
                                    .put("data", b64)
                                    .put("mimeType", "audio/pcm;rate=16000"),
                            ),
                        ).toString()

                        if (isSetupComplete.get()) {
                            activeSocket?.send(chunkMsg)
                        } else {
                            synchronized(audioQueueLock) {
                                if (isSetupComplete.get()) {
                                    activeSocket?.send(chunkMsg)
                                } else {
                                    if (pendingAudioChunks.size >= 45) {
                                        pendingAudioChunks.removeFirst()
                                    }
                                    pendingAudioChunks.addLast(chunkMsg)
                                }
                            }
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                stopMicStreaming()
            }
        }.apply { start() }
    }

    private fun stopMicStreaming() {
        isCapturingMic.set(false)
        try {
            echoCanceler?.release()
        } catch (_: Exception) {
        }
        echoCanceler = null
        try {
            audioRecord?.stop()
        } catch (_: Exception) {
        }
        try {
            audioRecord?.release()
        } catch (_: Exception) {
        }
        audioRecord = null
    }

    private fun writeOutputAudio(pcm: ByteArray) {
        if (audioTrack == null) {
            val minBuf = AudioTrack.getMinBufferSize(
                OUTPUT_SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            audioTrack = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(OUTPUT_SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setBufferSizeInBytes(maxOf(minBuf * 2, 8192))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
                .apply { play() }
        }
        audioTrack?.write(pcm, 0, pcm.size)
    }

    @ReactMethod
    fun stopLiveTurn(promise: Promise) {
        stopLiveTurnInternal()
        promise.resolve(true)
    }

    private fun stopLiveTurnInternal() {
        isTurnActive.set(false)
        turnTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        turnTimeoutRunnable = null
        stopMicStreaming()
        try {
            activeSocket?.close(1000, "done")
        } catch (_: Exception) {
        }
        activeSocket = null
        try {
            audioTrack?.stop()
        } catch (_: Exception) {
        }
        try {
            audioTrack?.release()
        } catch (_: Exception) {
        }
        audioTrack = null
    }
}

