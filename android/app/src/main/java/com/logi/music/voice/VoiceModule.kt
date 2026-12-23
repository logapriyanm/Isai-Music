package com.logi.music.voice

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.logi.music.widget.IsaiWidgetProvider

class VoiceModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext),
    WakeWordEventBus.Listener,
    LifecycleEventListener {

    private var isAppInForeground = true

    init {
        WakeWordEventBus.listener = this
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = "VoiceWakeWord"

    @ReactMethod
    fun startWakeWordService(accessKeyOverride: String?, promise: Promise) {
        if (!isAppInForeground && reactContext.currentActivity == null) {
            promise.reject(
                "NOT_IN_FOREGROUND",
                "Microphone wake-word service can only be started while the app is visible.",
            )
            return
        }

        val hasMic = ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasMic) {
            promise.reject(
                "PERMISSION_DENIED",
                "RECORD_AUDIO permission is not granted.",
            )
            return
        }

        try {
            val intent = Intent(reactContext, WakeWordService::class.java).apply {
                action = WakeWordService.ACTION_START
                if (!accessKeyOverride.isNullOrBlank()) {
                    putExtra(WakeWordService.EXTRA_ACCESS_KEY, accessKeyOverride)
                }
            }
            ContextCompat.startForegroundService(reactContext, intent)
            promise.resolve(true)
        } catch (ex: Exception) {
            promise.reject(
                "SERVICE_START_FAILED",
                ex.message ?: "Failed to start WakeWordService.",
                ex,
            )
        }
    }

    @ReactMethod
    fun pauseWakeWordService(promise: Promise) {
        if (!WakeWordEventBus.isServiceAlive) {
            promise.resolve(false)
            return
        }
        try {
            val intent = Intent(reactContext, WakeWordService::class.java).apply {
                action = WakeWordService.ACTION_PAUSE
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun resumeWakeWordService(promise: Promise) {
        if (!WakeWordEventBus.isServiceAlive) {
            startWakeWordService(null, promise)
            return
        }
        try {
            val intent = Intent(reactContext, WakeWordService::class.java).apply {
                action = WakeWordService.ACTION_RESUME
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (ex: Exception) {
            promise.reject(
                "SERVICE_RESUME_FAILED",
                ex.message ?: "Failed to resume WakeWordService.",
                ex,
            )
        }
    }

    @ReactMethod
    fun stopWakeWordService(promise: Promise) {
        try {
            val intent = Intent(reactContext, WakeWordService::class.java).apply {
                action = WakeWordService.ACTION_STOP
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (_: Exception) {
            reactContext.stopService(Intent(reactContext, WakeWordService::class.java))
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        val engine = WakeWordEngine(reactContext)
        val map = Arguments.createMap().apply {
            putBoolean("isRunning", WakeWordEventBus.isRunning)
            putBoolean("hasKeywordModel", engine.hasKeywordModel())
            putBoolean("hasBuildConfigKey", engine.hasBuildConfigAccessKey())
            putString("lastError", WakeWordEventBus.lastError)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun setWidgetVoiceActive(active: Boolean) {
        IsaiWidgetProvider.setVoiceActive(reactContext, active)
    }

    @ReactMethod
    fun isNetworkAvailable(promise: Promise) {
        try {
            val cm = reactContext.getSystemService(ConnectivityManager::class.java)
            val net = cm?.activeNetwork
            val caps = if (net != null) cm.getNetworkCapabilities(net) else null
            val online = caps != null &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            promise.resolve(online)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
        // Required for RN NativeEventEmitter
    }

    @ReactMethod
    fun consumePendingExternalCommand(promise: Promise) {
        val pending = WakeWordEventBus.pendingExternalCommand
        WakeWordEventBus.pendingExternalCommand = null
        promise.resolve(pending)
    }

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {
        // Required for RN NativeEventEmitter
    }

    override fun onExternalCommand(command: String) {
        WakeWordEventBus.pendingExternalCommand = null
        val params = Arguments.createMap().apply {
            putString("command", command)
            putDouble("timestamp", System.currentTimeMillis().toDouble())
        }
        emit("ExternalVoiceCommand", params)
    }

    override fun onWakeWordDetected(keywordIndex: Int) {
        val params = Arguments.createMap().apply {
            putInt("keywordIndex", keywordIndex)
            putString("keyword", "Hey Nancy")
            putDouble("timestamp", System.currentTimeMillis().toDouble())
        }
        emit("VoiceWakeWordDetected", params)
    }

    override fun onStatusChanged(isRunning: Boolean) {
        val params = Arguments.createMap().apply {
            putBoolean("isRunning", isRunning)
        }
        emit("VoiceServiceStatusChanged", params)
    }

    override fun onError(code: String, message: String) {
        val params = Arguments.createMap().apply {
            putString("code", code)
            putString("message", message)
        }
        emit("VoiceServiceError", params)
    }

    private fun emit(eventName: String, params: com.facebook.react.bridge.WritableMap) {
        if (!reactContext.hasActiveReactInstance()) {
            return
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    override fun onHostResume() {
        isAppInForeground = true
        WakeWordEventBus.isAppInForeground = true
    }

    override fun onHostPause() {
        isAppInForeground = false
        WakeWordEventBus.isAppInForeground = false
    }

    override fun onHostDestroy() {
        isAppInForeground = false
        WakeWordEventBus.isAppInForeground = false
    }

    override fun invalidate() {
        super.invalidate()
        if (WakeWordEventBus.listener === this) {
            WakeWordEventBus.listener = null
        }
        reactContext.removeLifecycleEventListener(this)
    }
}

