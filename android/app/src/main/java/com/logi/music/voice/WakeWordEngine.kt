package com.logi.music.voice

import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import org.json.JSONObject
import org.vosk.Recognizer
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.sqrt

class WakeWordEngine(private val context: Context) {

    companion object {
        const val MODEL_ASSET_PATH = "vosk-model-en-us"
        private const val SAMPLE_RATE_INT = 16000
        private const val SAMPLE_RATE = 16000.0f
        private const val WAKE_GRAMMAR =
            "[\"hey nancy\", \"ok nancy\", \"hey\", \"ok\", \"nancy\", \"play\", \"pause\", \"stop\", \"music\", \"song\", \"hello\", \"hi\", \"yes\", \"no\", \"what\", \"the\", \"is\", \"and\", \"[unk]\"]"
        private const val COOLDOWN_MS = 2500L
        private const val MIN_WORD_CONFIDENCE = 0.65
        private const val MIN_AVG_CONFIDENCE = 0.75
        private const val MIN_SPEECH_RMS = 250.0
        private const val ENERGY_WINDOW_MS = 1800L
        private val TWO_WORD_WAKE_RE =
            Regex("(?:^|\\s)(hey|ok)\\s+nancy(?:\\s|$)")
    }

    private var audioThread: Thread? = null
    private val isListening = AtomicBoolean(false)
    private var recentPeakRms = 0.0
    private var lastSpeechEnergyMs = 0L

    @Volatile
    private var lastTriggerMs: Long = 0L

    @Volatile
    private var startGeneration: Long = 0L

    fun hasKeywordModel(): Boolean = VoskModelHolder.hasModelAssets(context)

    fun hasBuildConfigAccessKey(): Boolean = true

    fun start(
        @Suppress("UNUSED_PARAMETER") accessKeyOverride: String?,
        onDetected: (keywordIndex: Int) -> Unit,
        onError: (code: String, message: String) -> Unit,
    ): Boolean {
        stopAndRelease()

        if (!hasKeywordModel()) {
            onError(
                "MISSING_KEYWORD_MODEL",
                "Offline Vosk model not found in assets/$MODEL_ASSET_PATH.",
            )
            return false
        }

        val gen = synchronized(this) {
            recentPeakRms = 0.0
            lastSpeechEnergyMs = 0L
            startGeneration += 1
            startGeneration
        }

        VoskModelHolder.getOrLoad(
            context,
            onSuccess = { unpackedModel ->
                synchronized(this) {
                    if (gen != startGeneration) {
                        return@getOrLoad
                    }
                    try {
                        val minBuf = AudioRecord.getMinBufferSize(
                            SAMPLE_RATE_INT,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT,
                        )
                        val bufferSize = maxOf(minBuf * 2, SAMPLE_RATE_INT / 2)
                        val recorder = AudioRecord(
                            MediaRecorder.AudioSource.VOICE_RECOGNITION,
                            SAMPLE_RATE_INT,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT,
                            bufferSize,
                        )
                        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                            recorder.release()
                            onError(
                                "VOSK_START_FAILED",
                                "Failed to initialize wake-word AudioRecord.",
                            )
                            return@getOrLoad
                        }

                        val sessionId = recorder.audioSessionId
                        val aec = try {
                            if (AcousticEchoCanceler.isAvailable()) {
                                AcousticEchoCanceler.create(sessionId)?.apply { enabled = true }
                            } else {
                                null
                            }
                        } catch (_: Exception) {
                            null
                        }
                        val ns = try {
                            if (NoiseSuppressor.isAvailable()) {
                                NoiseSuppressor.create(sessionId)?.apply { enabled = true }
                            } else {
                                null
                            }
                        } catch (_: Exception) {
                            null
                        }

                        val recognizer = Recognizer(unpackedModel, SAMPLE_RATE, WAKE_GRAMMAR).apply {
                            setWords(true)
                        }
                        isListening.set(true)
                        recorder.startRecording()

                        val worker = Thread({
                            val chunk = ShortArray(1600)
                            try {
                                while (isListening.get() && gen == startGeneration) {
                                    val read = recorder.read(chunk, 0, chunk.size)
                                    if (read > 0) {
                                        updateSpeechEnergy(chunk, read)
                                        val isFinal = recognizer.acceptWaveForm(chunk, read)
                                        if (isFinal) {
                                            checkFinalWakePhrase(
                                                recognizer.result,
                                                onDetected = onDetected,
                                            )
                                        }
                                    } else if (read < 0) {
                                        break
                                    }
                                }
                            } catch (ex: Exception) {
                                if (isListening.get()) {
                                    onError(
                                        "VOSK_RUNTIME_ERROR",
                                        ex.message ?: "Vosk wake-word recognition error.",
                                    )
                                }
                            } finally {
                                try {
                                    recorder.stop()
                                } catch (_: Exception) {
                                }
                                try {
                                    recorder.release()
                                } catch (_: Exception) {
                                }
                                try {
                                    aec?.release()
                                } catch (_: Exception) {
                                }
                                try {
                                    ns?.release()
                                } catch (_: Exception) {
                                }
                                try {
                                    recognizer.close()
                                } catch (_: Exception) {
                                }
                            }
                        }, "IsaiWakeWordAudio")
                        audioThread = worker
                        worker.start()
                    } catch (ex: Exception) {
                        isListening.set(false)
                        onError(
                            "VOSK_START_FAILED",
                            ex.message ?: "Failed to start Vosk wake-word recognizer.",
                        )
                    }
                }
            },
            onError = { exception ->
                onError(
                    "VOSK_UNPACK_FAILED",
                    exception.message ?: "Failed to unpack offline Vosk model.",
                )
            },
        )
        return true
    }

    private fun updateSpeechEnergy(samples: ShortArray, count: Int) {
        var sumSq = 0.0
        for (i in 0 until count) {
            val s = samples[i].toDouble()
            sumSq += s * s
        }
        val rms = sqrt(sumSq / count)
        val now = System.currentTimeMillis()
        if (now - lastSpeechEnergyMs > ENERGY_WINDOW_MS) {
            recentPeakRms = rms
            lastSpeechEnergyMs = now
        } else if (rms >= recentPeakRms) {
            recentPeakRms = rms
            lastSpeechEnergyMs = now
        }
    }

    private fun checkFinalWakePhrase(
        rawJson: String?,
        onDetected: (keywordIndex: Int) -> Unit,
    ) {
        if (rawJson.isNullOrBlank() || !isListening.get()) {
            return
        }
        val json = try {
            JSONObject(rawJson)
        } catch (_: Exception) {
            return
        }
        val phrase = json.optString("text", "").lowercase().trim()
        if (phrase.isEmpty() || !TWO_WORD_WAKE_RE.containsMatchIn(phrase)) {
            return
        }

        val now = System.currentTimeMillis()
        if (now - lastSpeechEnergyMs > ENERGY_WINDOW_MS || recentPeakRms < MIN_SPEECH_RMS) {
            return
        }

        if (!hasSufficientWakeConfidence(json)) {
            return
        }

        if (now - lastTriggerMs < COOLDOWN_MS) {
            return
        }
        lastTriggerMs = now
        isListening.set(false)
        onDetected(0)
    }

    private fun hasSufficientWakeConfidence(json: JSONObject): Boolean {
        val words = json.optJSONArray("result") ?: return false
        if (words.length() == 0) {
            return false
        }
        for (i in 0 until words.length()) {
            val item = words.optJSONObject(i) ?: continue
            val word = item.optString("word", "").lowercase().trim()
            val conf = item.optDouble("conf", 0.0)
            if (word == "hey nancy" || word == "ok nancy") {
                if (conf >= MIN_AVG_CONFIDENCE) {
                    return true
                }
            }
            if ((word == "hey" || word == "ok") && i + 1 < words.length()) {
                val nextItem = words.optJSONObject(i + 1) ?: continue
                val nextWord = nextItem.optString("word", "").lowercase().trim()
                val nextConf = nextItem.optDouble("conf", 0.0)
                if (nextWord == "nancy") {
                    val avgConf = (conf + nextConf) / 2.0
                    if (conf >= MIN_WORD_CONFIDENCE &&
                        nextConf >= MIN_WORD_CONFIDENCE &&
                        avgConf >= MIN_AVG_CONFIDENCE
                    ) {
                        return true
                    }
                }
            }
        }
        return false
    }

    fun stopAndRelease() {
        val threadToJoin: Thread?
        synchronized(this) {
            startGeneration += 1
            isListening.set(false)
            recentPeakRms = 0.0
            lastSpeechEnergyMs = 0L
            threadToJoin = audioThread
            audioThread = null
        }
        if (threadToJoin != null && threadToJoin !== Thread.currentThread()) {
            try {
                threadToJoin.join(350L)
            } catch (_: Exception) {
            }
        }
    }
}
