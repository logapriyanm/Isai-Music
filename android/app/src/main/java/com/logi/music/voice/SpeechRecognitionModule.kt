package com.logi.music.voice

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener as VoskRecognitionListener
import org.vosk.android.SpeechService
import org.vosk.android.StorageService
import java.io.IOException

class SpeechRecognitionModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var speechRecognizer: SpeechRecognizer? = null
    private var voskModel: Model? = null
    private var preloadedVoskModel: Model? = null
    private var voskSpeechService: SpeechService? = null
    private var lastVoskPartial: String = ""
    private var lastGooglePartial: String = ""
    private var sessionStartMs: Long = 0L
    private val mainHandler = Handler(Looper.getMainLooper())
    private var timeoutRunnable: Runnable? = null
    private var voskSilenceRunnable: Runnable? = null

    override fun getName(): String = "SpeechRecognition"

    private fun hasVoskModel(): Boolean {
        return try {
            val entries = reactContext.assets.list(WakeWordEngine.MODEL_ASSET_PATH)
            entries != null && entries.isNotEmpty()
        } catch (_: IOException) {
            false
        }
    }

    @ReactMethod
    fun checkAvailability(promise: Promise) {
        val standardAvailable = SpeechRecognizer.isRecognitionAvailable(reactContext)
        val androidOnDevice = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            SpeechRecognizer.isOnDeviceRecognitionAvailable(reactContext)
        } else {
            false
        }
        val voskAvailable = hasVoskModel()
        val onDeviceAvailable = standardAvailable || androidOnDevice || voskAvailable
        val map = Arguments.createMap().apply {
            putBoolean("onDeviceAvailable", onDeviceAvailable)
            putBoolean("standardAvailable", standardAvailable || voskAvailable)
            putBoolean("voskModelReady", voskAvailable)
            putBoolean("androidOnDeviceReady", androidOnDevice)
            putInt("apiLevel", Build.VERSION.SDK_INT)
            putString(
                "reason",
                if (!onDeviceAvailable) {
                    "Speech recognition is unavailable on this device."
                } else {
                    null
                },
            )
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun warmUpOfflineModel(promise: Promise) {
        if (!VoskModelHolder.hasModelAssets(reactContext)) {
            promise.resolve(false)
            return
        }
        VoskModelHolder.getOrLoad(
            reactContext,
            onSuccess = { unpacked ->
                preloadedVoskModel = unpacked
                promise.resolve(true)
            },
            onError = { _ ->
                promise.resolve(false)
            },
        )
    }

    @ReactMethod
    fun startListening(options: ReadableMap?, promise: Promise) {
        val hasMic = ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasMic) {
            promise.reject("PERMISSION_DENIED", "RECORD_AUDIO permission is required.")
            return
        }

        sessionStartMs = System.currentTimeMillis()
        lastGooglePartial = ""
        val preferredEngine = options?.getString("preferredEngine") ?: "auto"
        val language = options?.getString("language")?.takeIf { it.isNotBlank() } ?: "en-IN"
        val silenceMs = if (options?.hasKey("silenceTimeoutMs") == true) {
            maxOf(options.getInt("silenceTimeoutMs"), 2000)
        } else {
            2200
        }
        val maxDurationMs = if (options?.hasKey("maxDurationMs") == true) {
            options.getInt("maxDurationMs").toLong()
        } else {
            10_000L
        }
        val startDelayMs = if (options?.hasKey("startDelayMs") == true) {
            options.getInt("startDelayMs").toLong().coerceIn(0L, 1500L)
        } else {
            0L
        }

        val launchBlock = Runnable {
            val googleAvailable = SpeechRecognizer.isRecognitionAvailable(reactContext)
            val useBackgroundVosk = !WakeWordEventBus.isAppInForeground && hasVoskModel()
            if (preferredEngine == "vosk" || !googleAvailable || useBackgroundVosk) {
                if (hasVoskModel()) {
                    startVoskFallback(maxDurationMs, promise)
                } else {
                    promise.reject(
                        "RECOGNITION_UNAVAILABLE",
                        "Speech recognition is unavailable on this device.",
                    )
                }
                return@Runnable
            }
            startGoogleSpeech(language, silenceMs, maxDurationMs, promise)
        }

        if (startDelayMs > 0L) {
            mainHandler.postDelayed(launchBlock, startDelayMs)
        } else {
            launchBlock.run()
        }
    }

    private fun startGoogleSpeech(
        language: String,
        silenceMs: Int,
        maxDurationMs: Long,
        promise: Promise,
    ) {

        UiThreadUtil.runOnUiThread {
            try {
                destroyRecognizerLocked()
                destroyVoskLocked()

                val recognizer = SpeechRecognizer.createSpeechRecognizer(reactContext)
                recognizer.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        Log.d("SpeechRecognition", "Google onReadyForSpeech")
                        emit("SpeechStatusChanged", Arguments.createMap().apply {
                            putString("status", "listening")
                        })
                    }

                    override fun onBeginningOfSpeech() {
                        Log.d("SpeechRecognition", "Google onBeginningOfSpeech")
                    }

                    override fun onRmsChanged(rmsdB: Float) {}

                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {
                        Log.d("SpeechRecognition", "Google onEndOfSpeech")
                        emit("SpeechStatusChanged", Arguments.createMap().apply {
                            putString("status", "processing")
                        })
                    }

                    override fun onError(error: Int) {
                        clearTimeout()
                        val partial = lastGooglePartial.trim()
                        destroyRecognizerLocked()

                        // If Google already produced a partial transcript before silence/no-match, use it
                        if (
                            partial.isNotEmpty() &&
                            (error == SpeechRecognizer.ERROR_NO_MATCH ||
                                error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                        ) {
                            emitGoogleFinal(listOf(partial), null)
                            return
                        }

                        val shouldFallbackToVosk = hasVoskModel() && (
                            error == SpeechRecognizer.ERROR_NETWORK ||
                                error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ||
                                error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ||
                                error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
                                error == SpeechRecognizer.ERROR_SERVER ||
                                error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY
                            )
                        if (shouldFallbackToVosk) {
                            Log.d("SpeechRecognition", "Google error=$error, falling back to Vosk")
                            startVoskFallback(maxDurationMs, null)
                            return
                        }

                        val code = mapErrorCode(error)
                        val message = mapErrorMessage(error)
                        Log.d("SpeechRecognition", "Google speech error=$error ($code): $message")
                        emit("SpeechError", Arguments.createMap().apply {
                            putString("code", code)
                            putString("message", message)
                        })
                    }

                    override fun onResults(results: Bundle?) {
                        clearTimeout()
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val scores = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
                        destroyRecognizerLocked()
                        emitGoogleFinal(matches, scores)
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull().orEmpty()
                        if (text.isNotEmpty()) {
                            Log.d("SpeechRecognition", "Google partial='$text'")
                            lastGooglePartial = text
                            emit("SpeechPartialResult", Arguments.createMap().apply {
                                putString("text", text)
                            })
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                    )
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
                    putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, reactContext.packageName)
                    putExtra(
                        RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS,
                        3500L,
                    )
                    putExtra(
                        RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS,
                        silenceMs.toLong(),
                    )
                    putExtra(
                        RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS,
                        silenceMs.toLong(),
                    )
                }

                speechRecognizer = recognizer
                scheduleTimeout(maxDurationMs)
                recognizer.startListening(intent)
                promise.resolve(true)
            } catch (ex: Exception) {
                destroyRecognizerLocked()
                if (hasVoskModel()) {
                    startVoskFallback(maxDurationMs, promise)
                } else {
                    promise.reject(
                        "SPEECH_START_FAILED",
                        ex.message ?: "Failed to start speech recognition.",
                        ex,
                    )
                }
            }
        }
    }

    private fun emitGoogleFinal(matches: List<String>?, scores: FloatArray?) {
        val text = matches?.firstOrNull().orEmpty().trim()
        if (text.isEmpty()) {
            emit("SpeechError", Arguments.createMap().apply {
                putString("code", "NO_MATCH")
                putString("message", "Could not recognize a command.")
            })
            return
        }
        val alternatives = Arguments.createArray()
        matches?.forEach { alternatives.pushString(it) }
        val latencyMs = (System.currentTimeMillis() - sessionStartMs).coerceAtLeast(0L)
        Log.d("SpeechRecognition", "Google final='$text' latencyMs=$latencyMs")
        emit("SpeechFinalResult", Arguments.createMap().apply {
            putString("text", text)
            putArray("alternatives", alternatives)
            putDouble("confidence", scores?.firstOrNull()?.toDouble() ?: 0.95)
            putString("engine", "google_speech")
            putDouble("latencyMs", latencyMs.toDouble())
        })
    }

    private fun startVoskFallback(maxDurationMs: Long, promise: Promise?) {
        lastVoskPartial = ""
        VoskModelHolder.getOrLoad(
            reactContext,
            onSuccess = { unpackedModel ->
                preloadedVoskModel = unpackedModel
                startVoskWithModel(unpackedModel, maxDurationMs, promise)
            },
            onError = { exception ->
                promise?.reject(
                    "VOSK_UNPACK_FAILED",
                    exception.message ?: "Failed to load offline speech model.",
                    exception,
                ) ?: emit("SpeechError", Arguments.createMap().apply {
                    putString("code", "VOSK_UNPACK_FAILED")
                    putString(
                        "message",
                        exception.message ?: "Failed to load offline speech model.",
                    )
                })
            },
        )
    }

    private fun startVoskWithModel(
        unpackedModel: Model,
        maxDurationMs: Long,
        promise: Promise?,
    ) {
        UiThreadUtil.runOnUiThread {
            try {
                destroyVoskLocked()
                voskModel = unpackedModel
                val recognizer = Recognizer(unpackedModel, 16000.0f)
                val service = SpeechService(recognizer, 16000.0f)
                voskSpeechService = service

                emit("SpeechStatusChanged", Arguments.createMap().apply {
                    putString("status", "listening")
                })
                scheduleTimeout(maxDurationMs)

                service.startListening(object : VoskRecognitionListener {
                    override fun onPartialResult(hypothesis: String?) {
                        val text = extractJsonField(hypothesis, "partial")
                        if (text.isNotEmpty()) {
                            lastVoskPartial = text
                            emit("SpeechPartialResult", Arguments.createMap().apply {
                                putString("text", text)
                            })
                            scheduleVoskSilenceCommit()
                        }
                    }

                    override fun onResult(hypothesis: String?) {
                        val text = extractJsonField(hypothesis, "text")
                        if (text.isNotEmpty()) {
                            completeVoskResult(text)
                        }
                    }

                    override fun onFinalResult(hypothesis: String?) {
                        val text = extractJsonField(hypothesis, "text")
                            .ifEmpty { lastVoskPartial }
                        if (text.isNotEmpty()) {
                            completeVoskResult(text)
                        } else {
                            clearTimeout()
                            destroyVoskLocked()
                            emit("SpeechError", Arguments.createMap().apply {
                                putString("code", "NO_MATCH")
                                putString("message", "Could not recognize a command.")
                            })
                        }
                    }

                    override fun onError(exception: Exception?) {
                        clearTimeout()
                        destroyVoskLocked()
                        emit("SpeechError", Arguments.createMap().apply {
                            putString("code", "VOSK_ERROR")
                            putString(
                                "message",
                                exception?.message ?: "Offline speech recognition failed.",
                            )
                        })
                    }

                    override fun onTimeout() {
                        clearTimeout()
                        val fallback = lastVoskPartial
                        destroyVoskLocked()
                        if (fallback.isNotEmpty()) {
                            emitVoskFinal(fallback)
                        } else {
                            emit("SpeechError", Arguments.createMap().apply {
                                putString("code", "SPEECH_TIMEOUT")
                                putString(
                                    "message",
                                    "No speech detected before timeout.",
                                )
                            })
                        }
                    }
                })
                promise?.resolve(true)
            } catch (ex: Exception) {
                clearTimeout()
                destroyVoskLocked()
                promise?.reject(
                    "SPEECH_START_FAILED",
                    ex.message ?: "Failed to start offline Vosk speech recognition.",
                    ex,
                ) ?: emit("SpeechError", Arguments.createMap().apply {
                    putString("code", "SPEECH_START_FAILED")
                    putString(
                        "message",
                        ex.message ?: "Failed to start offline Vosk speech recognition.",
                    )
                })
            }
        }
    }

    private fun completeVoskResult(text: String) {
        clearTimeout()
        destroyVoskLocked()
        emitVoskFinal(text)
    }

    private fun emitVoskFinal(text: String) {
        val latencyMs = (System.currentTimeMillis() - sessionStartMs).coerceAtLeast(0L)
        val alternatives = Arguments.createArray().apply {
            pushString(text)
        }
        emit("SpeechFinalResult", Arguments.createMap().apply {
            putString("text", text)
            putArray("alternatives", alternatives)
            putDouble("confidence", 0.9)
            putString("engine", "vosk_offline")
            putDouble("latencyMs", latencyMs.toDouble())
        })
    }

    private fun extractJsonField(rawJson: String?, field: String): String {
        if (rawJson.isNullOrBlank()) {
            return ""
        }
        return try {
            JSONObject(rawJson).optString(field, "").trim()
        } catch (_: Exception) {
            ""
        }
    }

    @ReactMethod
    fun stopListening(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            clearTimeout()
            speechRecognizer?.stopListening()
            voskSpeechService?.stop()
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun cancelListening(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            clearTimeout()
            destroyRecognizerLocked()
            destroyVoskLocked()
            emit("SpeechStatusChanged", Arguments.createMap().apply {
                putString("status", "idle")
            })
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {}

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {}

    private fun scheduleTimeout(durationMs: Long) {
        clearTimeout()
        val runnable = Runnable {
            val pendingGoogle = lastGooglePartial.trim()
            val pendingVosk = lastVoskPartial.trim()
            destroyRecognizerLocked()
            destroyVoskLocked()
            if (pendingGoogle.isNotEmpty()) {
                emitGoogleFinal(listOf(pendingGoogle), null)
            } else if (pendingVosk.isNotEmpty()) {
                emitVoskFinal(pendingVosk)
            } else {
                emit("SpeechError", Arguments.createMap().apply {
                    putString("code", "SPEECH_TIMEOUT")
                    putString("message", "Speech recognition timed out without a command.")
                })
            }
        }
        timeoutRunnable = runnable
        mainHandler.postDelayed(runnable, durationMs)
    }

    private fun scheduleVoskSilenceCommit() {
        voskSilenceRunnable?.let { mainHandler.removeCallbacks(it) }
        val runnable = Runnable {
            val text = lastVoskPartial.trim()
            if (text.isNotEmpty() && voskSpeechService != null) {
                completeVoskResult(text)
            }
        }
        voskSilenceRunnable = runnable
        mainHandler.postDelayed(runnable, 1500L)
    }

    private fun clearTimeout() {
        timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        timeoutRunnable = null
        voskSilenceRunnable?.let { mainHandler.removeCallbacks(it) }
        voskSilenceRunnable = null
    }

    private fun destroyRecognizerLocked() {
        speechRecognizer?.cancel()
        speechRecognizer?.destroy()
        speechRecognizer = null
        lastGooglePartial = ""
    }

    private fun destroyVoskLocked() {
        try {
            voskSpeechService?.stop()
        } catch (_: Exception) {
        }
        try {
            voskSpeechService?.shutdown()
        } catch (_: Exception) {
        }
        voskSpeechService = null
        voskModel = null
        lastVoskPartial = ""
    }

    private fun emit(eventName: String, params: WritableMap) {
        if (!reactContext.hasActiveReactInstance()) {
            return
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    private fun mapErrorCode(error: Int): String = when (error) {
        SpeechRecognizer.ERROR_AUDIO -> "AUDIO_ERROR"
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "PERMISSION_DENIED"
        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED -> "LANGUAGE_NOT_SUPPORTED"
        SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> "LANGUAGE_UNAVAILABLE"
        SpeechRecognizer.ERROR_NO_MATCH -> "NO_MATCH"
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "RECOGNIZER_BUSY"
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "SPEECH_TIMEOUT"
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "OFFLINE_UNAVAILABLE"
        else -> "RECOGNITION_ERROR_$error"
    }

    private fun mapErrorMessage(error: Int): String = when (error) {
        SpeechRecognizer.ERROR_AUDIO -> "Microphone audio capture error."
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission is required."
        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED -> "Selected language is not supported."
        SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> "Language pack is unavailable."
        SpeechRecognizer.ERROR_NO_MATCH -> "Could not recognize a command."
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech recognizer is busy."
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech detected before timeout."
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
            "Network unavailable for Google speech recognition."
        else -> "Speech recognition failed (code $error)."
    }

    override fun invalidate() {
        super.invalidate()
        UiThreadUtil.runOnUiThread {
            clearTimeout()
            destroyRecognizerLocked()
            destroyVoskLocked()
        }
    }
}
