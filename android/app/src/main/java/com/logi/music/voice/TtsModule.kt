package com.logi.music.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class TtsModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext),
    TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null
    private var isReady = false
    private val pendingPromises = ConcurrentHashMap<String, Promise>()
    private val pendingInitCallbacks = mutableListOf<() -> Unit>()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var selectedVoiceName: String? = null
    private var pitch: Float = 1.0f
    private var speechRate: Float = 1.0f

    override fun getName(): String = "VoiceTts"

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale("en", "IN")
            tts?.setPitch(pitch)
            tts?.setSpeechRate(speechRate)
            selectedVoiceName?.let { applyVoiceByName(it) }
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}

                override fun onDone(utteranceId: String?) {
                    // Wait for Android audio output buffer & room echo to settle on native Handler
                    // (works reliably even when screen is off and JS Choreographer timers pause).
                    mainHandler.postDelayed({
                        resolveUtterance(utteranceId, true)
                    }, 480L)
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    resolveUtterance(utteranceId, false)
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    resolveUtterance(utteranceId, false)
                }

                override fun onStop(utteranceId: String?, interrupted: Boolean) {
                    resolveUtterance(utteranceId, false)
                }
            })
            isReady = true
        } else {
            isReady = false
        }

        val callbacks = synchronized(pendingInitCallbacks) {
            val copy = pendingInitCallbacks.toList()
            pendingInitCallbacks.clear()
            copy
        }
        callbacks.forEach { it.invoke() }
    }

    private fun applyVoiceByName(voiceName: String?) {
        val engine = tts ?: return
        if (voiceName.isNullOrBlank()) {
            engine.language = Locale("en", "IN")
            return
        }
        val match = engine.voices?.firstOrNull { it.name == voiceName }
        if (match != null) {
            engine.voice = match
        }
    }

    private fun resolveUtterance(utteranceId: String?, result: Boolean) {
        if (utteranceId == null) return
        val promise = pendingPromises.remove(utteranceId) ?: return
        try {
            promise.resolve(result)
        } catch (_: Exception) {
        }
    }

    private fun resolveAllPending(result: Boolean) {
        val keys = pendingPromises.keys.toList()
        for (key in keys) {
            resolveUtterance(key, result)
        }
    }

    private fun ensureInitialized() {
        if (tts == null) {
            tts = TextToSpeech(reactContext.applicationContext, this)
        }
    }

    private fun whenReady(action: () -> Unit) {
        ensureInitialized()
        if (isReady) {
            action()
        } else {
            synchronized(pendingInitCallbacks) {
                pendingInitCallbacks.add(action)
            }
        }
    }

    @ReactMethod
    fun getAvailableVoices(promise: Promise) {
        whenReady {
            try {
                val voices = tts?.voices.orEmpty()
                    .filter { v ->
                        val lang = v.locale?.language?.lowercase().orEmpty()
                        lang == "en" || lang == "ta"
                    }
                    .sortedWith(
                        compareBy<Voice>(
                            {
                                val tag = "${it.locale?.language}-${it.locale?.country}".lowercase()
                                when (tag) {
                                    "en-in" -> 0
                                    "ta-in" -> 1
                                    "en-gb" -> 2
                                    "en-us" -> 3
                                    else -> 4
                                }
                            },
                            { it.isNetworkConnectionRequired },
                            { it.name },
                        ),
                    )
                    .take(18)

                val countsByLocale = mutableMapOf<String, Int>()
                val arr = Arguments.createArray()
                for (voice in voices) {
                    val lang = voice.locale?.language?.lowercase() ?: "en"
                    val country = voice.locale?.country?.uppercase() ?: ""
                    val localeTag = if (country.isNotEmpty()) "$lang-$country" else lang
                    val idx = (countsByLocale[localeTag] ?: 0) + 1
                    countsByLocale[localeTag] = idx

                    val regionLabel = when (localeTag.lowercase()) {
                        "en-in" -> "English (India)"
                        "ta-in" -> "Tamil (India)"
                        "en-us" -> "English (US)"
                        "en-gb" -> "English (UK)"
                        "en-au" -> "English (AU)"
                        else -> voice.locale?.displayName ?: localeTag
                    }
                    val suffix = voice.name
                        .substringAfterLast('#')
                        .substringAfterLast('-')
                        .take(10)
                    val label = if (suffix.isNotBlank()) {
                        "$regionLabel #$idx ($suffix)"
                    } else {
                        "$regionLabel #$idx"
                    }

                    arr.pushMap(
                        Arguments.createMap().apply {
                            putString("id", voice.name)
                            putString("label", label)
                            putString("locale", localeTag)
                            putBoolean("isNetwork", voice.isNetworkConnectionRequired)
                        },
                    )
                }
                promise.resolve(arr)
            } catch (ex: Exception) {
                promise.resolve(Arguments.createArray())
            }
        }
    }

    @ReactMethod
    fun setVoiceConfig(voiceName: String?, pitchVal: Double, rateVal: Double, promise: Promise) {
        selectedVoiceName = voiceName?.takeIf { it.isNotBlank() }
        pitch = pitchVal.toFloat().coerceIn(0.6f, 1.6f)
        speechRate = rateVal.toFloat().coerceIn(0.6f, 1.6f)

        ensureInitialized()
        if (isReady) {
            tts?.setPitch(pitch)
            tts?.setSpeechRate(speechRate)
            applyVoiceByName(selectedVoiceName)
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun previewVoice(
        text: String,
        voiceName: String?,
        pitchVal: Double,
        rateVal: Double,
        promise: Promise,
    ) {
        selectedVoiceName = voiceName?.takeIf { it.isNotBlank() }
        pitch = pitchVal.toFloat().coerceIn(0.6f, 1.6f)
        speechRate = rateVal.toFloat().coerceIn(0.6f, 1.6f)

        whenReady {
            if (!isReady || text.isBlank()) {
                promise.resolve(false)
                return@whenReady
            }
            tts?.setPitch(pitch)
            tts?.setSpeechRate(speechRate)
            applyVoiceByName(selectedVoiceName)
            speakInternal(text, promise)
        }
    }

    @ReactMethod
    fun speak(text: String, promise: Promise) {
        ensureInitialized()
        if (!isReady || text.isBlank()) {
            promise.resolve(false)
            return
        }
        speakInternal(text, promise)
    }

    private fun speakInternal(text: String, promise: Promise) {
        resolveAllPending(false)

        val utteranceId = "logi_${UUID.randomUUID()}"
        pendingPromises[utteranceId] = promise

        mainHandler.postDelayed({
            resolveUtterance(utteranceId, true)
        }, 12_000L)

        val result = tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
        if (result != TextToSpeech.SUCCESS) {
            resolveUtterance(utteranceId, false)
        }
    }

    @ReactMethod
    fun playPcm24k(chunks: ReadableArray, promise: Promise) {
        Thread {
            var track: AudioTrack? = null
            try {
                val sampleRate = 24000
                val minBuf = AudioTrack.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                )
                track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build(),
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build(),
                    )
                    .setBufferSizeInBytes(maxOf(minBuf * 2, 8192))
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()

                track.play()
                var totalBytes = 0
                for (i in 0 until chunks.size()) {
                    val b64 = chunks.getString(i) ?: continue
                    if (b64.isEmpty()) continue
                    val pcm = Base64.decode(b64, Base64.DEFAULT)
                    if (pcm.isNotEmpty()) {
                        track.write(pcm, 0, pcm.size)
                        totalBytes += pcm.size
                    }
                }
                val durationMs = (totalBytes.toLong() * 1000L) / (sampleRate * 2L)
                Thread.sleep(minOf(maxOf(durationMs, 150L), 12000L) + 450L)
                promise.resolve(true)
            } catch (ex: Exception) {
                promise.resolve(false)
            } finally {
                try {
                    track?.stop()
                } catch (_: Exception) {
                }
                try {
                    track?.release()
                } catch (_: Exception) {
                }
            }
        }.start()
    }

    @ReactMethod
    fun stop(promise: Promise) {
        tts?.stop()
        resolveAllPending(false)
        promise.resolve(true)
    }

    override fun invalidate() {
        super.invalidate()
        mainHandler.removeCallbacksAndMessages(null)
        resolveAllPending(false)
        tts?.stop()
        tts?.shutdown()
        tts = null
        isReady = false
    }
}
