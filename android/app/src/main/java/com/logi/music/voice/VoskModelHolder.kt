package com.logi.music.voice

import android.content.Context
import org.vosk.Model
import org.vosk.android.StorageService
import java.io.IOException

object VoskModelHolder {
    @Volatile
    private var cachedModel: Model? = null

    @Volatile
    private var isLoading = false

    private val lock = Any()
    private val pendingSuccess = mutableListOf<(Model) -> Unit>()
    private val pendingError = mutableListOf<(Exception) -> Unit>()

    fun hasModelAssets(context: Context): Boolean {
        return try {
            val entries = context.assets.list(WakeWordEngine.MODEL_ASSET_PATH)
            entries != null && entries.isNotEmpty()
        } catch (_: IOException) {
            false
        }
    }

    fun getCached(): Model? = cachedModel

    fun getOrLoad(
        context: Context,
        onSuccess: (Model) -> Unit,
        onError: (Exception) -> Unit,
    ) {
        cachedModel?.let {
            onSuccess(it)
            return
        }

        synchronized(lock) {
            cachedModel?.let {
                onSuccess(it)
                return
            }
            pendingSuccess.add(onSuccess)
            pendingError.add(onError)
            if (isLoading) {
                return
            }
            isLoading = true
        }

        StorageService.unpack(
            context.applicationContext,
            WakeWordEngine.MODEL_ASSET_PATH,
            "vosk-model",
            { unpackedModel ->
                val callbacks: List<(Model) -> Unit>
                synchronized(lock) {
                    cachedModel = unpackedModel
                    isLoading = false
                    callbacks = pendingSuccess.toList()
                    pendingSuccess.clear()
                    pendingError.clear()
                }
                callbacks.forEach { it(unpackedModel) }
            },
            { exception ->
                val callbacks: List<(Exception) -> Unit>
                synchronized(lock) {
                    isLoading = false
                    callbacks = pendingError.toList()
                    pendingSuccess.clear()
                    pendingError.clear()
                }
                callbacks.forEach { it(exception) }
            },
        )
    }
}

