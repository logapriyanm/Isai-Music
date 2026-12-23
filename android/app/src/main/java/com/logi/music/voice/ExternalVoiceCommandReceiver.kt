package com.logi.music.voice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.logi.music.MainActivity

/**
 * Receives external voice commands (e.g. from Nancy AI) via
 * `com.logi.music.ACTION_VOICE_COMMAND` and routes them to the active JS
 * voice command executor, or cold-starts MainActivity if needed.
 */
class ExternalVoiceCommandReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != ACTION_VOICE_COMMAND) return
        val cmd = intent.getStringExtra(EXTRA_COMMAND)?.trim().orEmpty()
        if (cmd.isEmpty()) return

        val listener = WakeWordEventBus.listener
        if (listener != null) {
            listener.onExternalCommand(cmd)
            return
        }

        WakeWordEventBus.pendingExternalCommand = cmd
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(EXTRA_COMMAND, cmd)
        }
        context.startActivity(launchIntent)
    }

    companion object {
        const val ACTION_VOICE_COMMAND = "com.logi.music.ACTION_VOICE_COMMAND"
        const val EXTRA_COMMAND = "command"
    }
}

