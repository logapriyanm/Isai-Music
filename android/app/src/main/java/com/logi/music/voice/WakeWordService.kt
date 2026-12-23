package com.logi.music.voice

import android.Manifest
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.logi.music.widget.IsaiWidgetProvider

object WakeWordEventBus {
    interface Listener {
        fun onWakeWordDetected(keywordIndex: Int)
        fun onStatusChanged(isRunning: Boolean)
        fun onError(code: String, message: String)
        fun onExternalCommand(command: String) {}
    }

    @Volatile
    var isRunning: Boolean = false

    @Volatile
    var isServiceAlive: Boolean = false

    @Volatile
    var isAppInForeground: Boolean = true

    @Volatile
    var lastError: String? = null

    @Volatile
    var pendingExternalCommand: String? = null

    @Volatile
    var listener: Listener? = null
}

class WakeWordService : Service() {

    companion object {
        const val ACTION_START = "com.logi.music.voice.ACTION_START"
        const val ACTION_STOP = "com.logi.music.voice.ACTION_STOP"
        const val ACTION_PAUSE = "com.logi.music.voice.ACTION_PAUSE"
        const val ACTION_RESUME = "com.logi.music.voice.ACTION_RESUME"
        const val EXTRA_ACCESS_KEY = "extra_access_key"
    }

    private var engine: WakeWordEngine? = null
    private var lastAccessKey: String? = null
    private var commandWakeLock: PowerManager.WakeLock? = null
    private var isPausedForCommand: Boolean = false
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private fun isNetworkOnline(): Boolean {
        return try {
            val cm = getSystemService(ConnectivityManager::class.java) ?: return false
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Exception) {
            false
        }
    }

    private fun registerNetworkMonitor() {
        if (networkCallback != null) return
        try {
            val cm = getSystemService(ConnectivityManager::class.java) ?: return
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    mainHandler.post {
                        if (WakeWordEventBus.isServiceAlive && !isPausedForCommand && !WakeWordEventBus.isRunning && isNetworkOnline()) {
                            startEngine(lastAccessKey)
                        }
                    }
                }

                override fun onLost(network: Network) {
                    mainHandler.post {
                        if (!isNetworkOnline() && WakeWordEventBus.isRunning) {
                            engine?.stopAndRelease()
                            WakeWordEventBus.isRunning = false
                            WakeWordEventBus.listener?.onStatusChanged(false)
                            updateNotification("Paused (No internet)")
                        }
                    }
                }

                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    mainHandler.post {
                        val online = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                        if (online) {
                            if (WakeWordEventBus.isServiceAlive && !isPausedForCommand && !WakeWordEventBus.isRunning) {
                                startEngine(lastAccessKey)
                            }
                        } else if (WakeWordEventBus.isRunning) {
                            engine?.stopAndRelease()
                            WakeWordEventBus.isRunning = false
                            WakeWordEventBus.listener?.onStatusChanged(false)
                            updateNotification("Paused (No internet)")
                        }
                    }
                }
            }
            cm.registerDefaultNetworkCallback(cb)
            networkCallback = cb
        } catch (_: Exception) {
        }
    }

    private fun unregisterNetworkMonitor() {
        val cb = networkCallback ?: return
        networkCallback = null
        try {
            getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(cb)
        } catch (_: Exception) {
        }
    }

    private fun acquireCommandWakeLock() {
        try {
            if (commandWakeLock == null) {
                val pm = getSystemService(PowerManager::class.java)
                commandWakeLock = pm?.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "Isai::NancyCommandLock",
                )?.apply {
                    setReferenceCounted(false)
                }
            }
            if (commandWakeLock?.isHeld == false) {
                commandWakeLock?.acquire(25_000L)
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseCommandWakeLock() {
        try {
            if (commandWakeLock?.isHeld == true) {
                commandWakeLock?.release()
            }
        } catch (_: Exception) {
        }
    }

    override fun onCreate() {
        super.onCreate()
        engine = WakeWordEngine(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopWakeWordAndSelf()
            return START_NOT_STICKY
        }

        if (intent?.action == ACTION_PAUSE) {
            isPausedForCommand = true
            acquireCommandWakeLock()
            engine?.stopAndRelease()
            WakeWordEventBus.isRunning = false
            WakeWordEventBus.listener?.onStatusChanged(false)
            updateNotification("Listening for command...")
            return START_NOT_STICKY
        }

        if (intent?.action == ACTION_RESUME) {
            isPausedForCommand = false
            IsaiWidgetProvider.setVoiceActive(this, false)
            releaseCommandWakeLock()
            if (WakeWordEventBus.isServiceAlive) {
                if (isNetworkOnline()) {
                    startEngine(lastAccessKey)
                } else {
                    WakeWordEventBus.isRunning = false
                    WakeWordEventBus.listener?.onStatusChanged(false)
                    updateNotification("Paused (No internet)")
                }
            } else {
                WakeWordEventBus.listener?.onError(
                    "SERVICE_NOT_ALIVE",
                    "Wake-word service is not running.",
                )
            }
            return START_NOT_STICKY
        }

        val hasMicPermission = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasMicPermission) {
            WakeWordEventBus.lastError = "RECORD_AUDIO permission is required."
            WakeWordEventBus.listener?.onError(
                "PERMISSION_DENIED",
                "RECORD_AUDIO permission is required.",
            )
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = WakeWordNotification.build(
            this,
            "Listening for \"Hey Nancy\"...",
        )

        val serviceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        } else {
            0
        }

        try {
            ServiceCompat.startForeground(
                this,
                WakeWordNotification.NOTIFICATION_ID,
                notification,
                serviceType,
            )
        } catch (ex: Exception) {
            WakeWordEventBus.isServiceAlive = false
            WakeWordEventBus.isRunning = false
            WakeWordEventBus.lastError = ex.message ?: "Foreground service not allowed in background."
            WakeWordEventBus.listener?.onError(
                "FGS_START_DENIED",
                WakeWordEventBus.lastError ?: "Foreground service not allowed.",
            )
            stopSelf()
            return START_NOT_STICKY
        }

        WakeWordEventBus.isServiceAlive = true
        isPausedForCommand = false
        lastAccessKey = intent?.getStringExtra(EXTRA_ACCESS_KEY)
        registerNetworkMonitor()
        if (isNetworkOnline()) {
            startEngine(lastAccessKey)
        } else {
            WakeWordEventBus.isRunning = false
            WakeWordEventBus.listener?.onStatusChanged(false)
            updateNotification("Paused (No internet)")
        }

        return START_NOT_STICKY
    }

    private fun playActivationChime() {
        Thread {
            var tg: ToneGenerator? = null
            try {
                tg = ToneGenerator(AudioManager.STREAM_MUSIC, 85)
                tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 180)
                Thread.sleep(220)
            } catch (_: Exception) {
            } finally {
                try {
                    tg?.release()
                } catch (_: Exception) {
                }
            }
        }.start()
    }

    private fun startEngine(accessKey: String?) {
        val started = engine?.start(
            accessKeyOverride = accessKey,
            onDetected = { keywordIndex ->
                acquireCommandWakeLock()
                IsaiWidgetProvider.setVoiceActive(this, true)
                playActivationChime()
                updateNotification("Detected \"Hey Nancy\"!")
                WakeWordEventBus.listener?.onWakeWordDetected(keywordIndex)
            },
            onError = { code, message ->
                WakeWordEventBus.lastError = message
                WakeWordEventBus.listener?.onError(code, message)
                stopWakeWordAndSelf()
            },
        ) ?: false

        if (started) {
            updateNotification("Listening for \"Hey Nancy\"...")
            WakeWordEventBus.isRunning = true
            WakeWordEventBus.lastError = null
            WakeWordEventBus.listener?.onStatusChanged(true)
        } else {
            stopWakeWordAndSelf()
        }
    }

    private fun updateNotification(statusText: String) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(
            WakeWordNotification.NOTIFICATION_ID,
            WakeWordNotification.build(this, statusText),
        )
    }

    private fun stopWakeWordAndSelf() {
        unregisterNetworkMonitor()
        IsaiWidgetProvider.setVoiceActive(this, false)
        releaseCommandWakeLock()
        engine?.stopAndRelease()
        WakeWordEventBus.isServiceAlive = false
        WakeWordEventBus.isRunning = false
        WakeWordEventBus.listener?.onStatusChanged(false)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        unregisterNetworkMonitor()
        IsaiWidgetProvider.setVoiceActive(this, false)
        releaseCommandWakeLock()
        engine?.stopAndRelease()
        engine = null
        WakeWordEventBus.isServiceAlive = false
        WakeWordEventBus.isRunning = false
        WakeWordEventBus.listener?.onStatusChanged(false)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}

