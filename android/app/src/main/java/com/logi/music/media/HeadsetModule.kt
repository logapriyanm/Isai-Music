package com.logi.music.media

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class HeadsetModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var receiverRegistered = false

    private val headsetReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_HEADSET_PLUG -> {
                    if (isInitialStickyBroadcast) {
                        return
                    }
                    val state = intent.getIntExtra("state", -1)
                    if (state == 0 || state == 1) {
                        emitHeadsetEvent(state == 1, "wired")
                    }
                }
                BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED -> {
                    val state = intent.getIntExtra(
                        BluetoothProfile.EXTRA_STATE,
                        BluetoothProfile.STATE_DISCONNECTED,
                    )
                    if (state == BluetoothProfile.STATE_CONNECTED) {
                        emitHeadsetEvent(true, "bluetooth")
                    } else if (state == BluetoothProfile.STATE_DISCONNECTED) {
                        emitHeadsetEvent(false, "bluetooth")
                    }
                }
            }
        }
    }

    init {
        registerReceiver()
    }

    override fun getName(): String = "HeadsetModule"

    private fun registerReceiver() {
        if (receiverRegistered) {
            return
        }
        try {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_HEADSET_PLUG)
                addAction(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                reactContext.registerReceiver(headsetReceiver, filter, Context.RECEIVER_EXPORTED)
            } else {
                reactContext.registerReceiver(headsetReceiver, filter)
            }
            receiverRegistered = true
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun isHeadsetConnected(promise: Promise) {
        try {
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            if (audioManager == null) {
                promise.resolve(false)
                return
            }
            val devices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            val connected = devices.any { dev ->
                dev.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    dev.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    dev.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
            }
            promise.resolve(connected)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun setMediaVolume(percent: Int, promise: Promise) {
        try {
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            if (audioManager == null) {
                promise.resolve(-1)
                return
            }
            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val clampedPct = percent.coerceIn(0, 100)
            val target = Math.round((clampedPct / 100.0) * max).toInt().coerceIn(0, max)
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
            promise.resolve(clampedPct)
        } catch (ex: Exception) {
            promise.reject("VOLUME_ERROR", ex.message ?: "Failed to set volume.", ex)
        }
    }

    @ReactMethod
    fun adjustMediaVolume(direction: Int, promise: Promise) {
        try {
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            if (audioManager == null) {
                promise.resolve(-1)
                return
            }
            val flag = if (direction >= 0) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER
            repeat(2) {
                audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, flag, 0)
            }
            val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            promise.resolve(((cur * 100.0) / max).toInt())
        } catch (ex: Exception) {
            promise.reject("VOLUME_ERROR", ex.message ?: "Failed to adjust volume.", ex)
        }
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {}

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {}

    private fun emitHeadsetEvent(connected: Boolean, type: String) {
        if (!reactContext.hasActiveReactInstance()) {
            return
        }
        val params = Arguments.createMap().apply {
            putBoolean("connected", connected)
            putString("type", type)
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("HeadsetConnectionChanged", params)
    }

    override fun invalidate() {
        super.invalidate()
        if (receiverRegistered) {
            try {
                reactContext.unregisterReceiver(headsetReceiver)
            } catch (_: Exception) {
            }
            receiverRegistered = false
        }
    }
}

