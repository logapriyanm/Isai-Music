package com.logi.music

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.logi.music.voice.ExternalVoiceCommandReceiver
import com.logi.music.voice.WakeWordEventBus
import com.logi.music.widget.IsaiWidgetProvider

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
    handleIncomingIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleIncomingIntent(intent)
  }

  private fun handleIncomingIntent(intent: Intent?) {
    val deepLinkCmd = if (intent?.data?.scheme == "logimusic" && intent.data?.host == "voice") {
      intent.data?.getQueryParameter("cmd")?.trim()
    } else {
      null
    }
    val extraCmd = intent?.getStringExtra(ExternalVoiceCommandReceiver.EXTRA_COMMAND)?.trim()
    val externalCmd = deepLinkCmd?.takeIf { it.isNotEmpty() } ?: extraCmd?.takeIf { it.isNotEmpty() }

    if (externalCmd != null) {
      intent?.removeExtra(ExternalVoiceCommandReceiver.EXTRA_COMMAND)
      val activeListener = WakeWordEventBus.listener
      if (activeListener != null) {
        activeListener.onExternalCommand(externalCmd)
      } else {
        WakeWordEventBus.pendingExternalCommand = externalCmd
        Handler(Looper.getMainLooper()).postDelayed({
          if (WakeWordEventBus.pendingExternalCommand == externalCmd) {
            WakeWordEventBus.listener?.onExternalCommand(externalCmd)
          }
        }, 450L)
      }
      return
    }

    if (intent?.getBooleanExtra(IsaiWidgetProvider.EXTRA_LAUNCH_VOICE, false) == true) {
      intent.removeExtra(IsaiWidgetProvider.EXTRA_LAUNCH_VOICE)
      Handler(Looper.getMainLooper()).postDelayed({
        WakeWordEventBus.listener?.onWakeWordDetected(0)
      }, 450L)
    } else if (intent?.getBooleanExtra(IsaiWidgetProvider.EXTRA_WIDGET_PLAY, false) == true) {
      intent.removeExtra(IsaiWidgetProvider.EXTRA_WIDGET_PLAY)
      Handler(Looper.getMainLooper()).postDelayed({
        val audioManager =
          getSystemService(android.content.Context.AUDIO_SERVICE) as? android.media.AudioManager
        val now = android.os.SystemClock.uptimeMillis()
        audioManager?.dispatchMediaKeyEvent(
          android.view.KeyEvent(now, now, android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0),
        )
        audioManager?.dispatchMediaKeyEvent(
          android.view.KeyEvent(now, now, android.view.KeyEvent.ACTION_UP, android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0),
        )
      }, 1200L)
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "LogiMusic"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
