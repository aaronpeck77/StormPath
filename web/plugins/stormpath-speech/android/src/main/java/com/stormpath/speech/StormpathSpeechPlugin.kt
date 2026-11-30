package com.stormpath.speech

import android.Manifest
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.Locale

@CapacitorPlugin(
    name = "StormpathSpeech",
    permissions = [Permission(
        strings = [Manifest.permission.RECORD_AUDIO],
        alias = StormpathSpeechPlugin.MIC_ALIAS,
    )],
)
class StormpathSpeechPlugin : Plugin(), TextToSpeech.OnInitListener {
    companion object {
        const val MIC_ALIAS = "microphone"
    }

    private data class PendingSpeak(
        val call: PluginCall,
        val text: String,
        val interrupt: Boolean,
        val rate: Double,
        val language: String?,
        val preferDownloadedVoice: Boolean,
        val retriesRemaining: Int = 8,
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var ttsFailed = false
    private var speaking = false
    private var utteranceSerial = 0
    private val pendingSpeaks = mutableListOf<PendingSpeak>()
    private var audioFocusRequest: AudioFocusRequest? = null
    private var audioFocusHeld = false

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS) {
            mainHandler.post {
                try {
                    tts?.stop()
                } catch (_: Exception) {
                }
                speaking = false
                releaseGuidanceFocus()
            }
        }
    }

    private var recognizer: SpeechRecognizer? = null
    private var activeListenCall: PluginCall? = null
    private var listenFinished = true
    private var latestListenText = ""
    private var lastHeardAt = 0L
    private var listenStartedAt = 0L

    private val listenPauseRunnable = object : Runnable {
        override fun run() {
            if (listenFinished) return
            val now = SystemClock.elapsedRealtime()
            if (latestListenText.isNotEmpty() && now - lastHeardAt > 1_150) {
                finishListen(latestListenText)
            } else if (now - listenStartedAt > 11_000) {
                finishListen(latestListenText)
            } else {
                mainHandler.postDelayed(this, 350)
            }
        }
    }

    private val ttsInitTimeoutRunnable = Runnable {
        if (!ttsReady && !ttsFailed && tts != null) {
            failTtsInit()
        }
    }

    override fun handleOnDestroy() {
        mainHandler.removeCallbacks(listenPauseRunnable)
        mainHandler.removeCallbacks(ttsInitTimeoutRunnable)
        try {
            recognizer?.destroy()
        } catch (_: Exception) {
        }
        recognizer = null
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (_: Exception) {
        }
        releaseGuidanceFocus()
        tts = null
        super.handleOnDestroy()
    }

    override fun onInit(status: Int) {
        mainHandler.post {
            mainHandler.removeCallbacks(ttsInitTimeoutRunnable)
            if (status == TextToSpeech.SUCCESS) {
                ttsReady = true
                ttsFailed = false
                val pending = pendingSpeaks.toList()
                pendingSpeaks.clear()
                pending.forEach { deliverSpeak(it) }
            } else {
                failTtsInit()
            }
        }
    }

    private fun failTtsInit() {
        mainHandler.removeCallbacks(ttsInitTimeoutRunnable)
        ttsFailed = true
        ttsReady = false
        try {
            tts?.shutdown()
        } catch (_: Exception) {
        }
        tts = null
        val pending = pendingSpeaks.toList()
        pendingSpeaks.clear()
        pending.forEach { it.call.reject("text-to-speech unavailable") }
    }

    @PluginMethod
    fun speak(call: PluginCall) {
        val text = call.getString("text")?.trim().orEmpty()
        if (text.isEmpty()) {
            call.reject("text required")
            return
        }
        val pending = PendingSpeak(
            call = call,
            text = text,
            interrupt = call.getBoolean("interrupt") ?: false,
            rate = call.getDouble("rate") ?: 0.5,
            language = call.getString("language")?.trim()?.takeIf { it.isNotEmpty() },
            preferDownloadedVoice = (call.getBoolean("preferEnhanced") ?: false) || (call.getBoolean("forAssistant") ?: false),
        )
        mainHandler.post {
            ensureTts()
            when {
                ttsReady -> deliverSpeak(pending)
                ttsFailed -> call.reject("text-to-speech unavailable")
                else -> pendingSpeaks.add(pending)
            }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        mainHandler.post {
            try {
                tts?.stop()
            } catch (_: Exception) {
            }
            speaking = false
            releaseGuidanceFocus()
            call.resolve()
        }
    }

    @PluginMethod
    fun isSpeaking(call: PluginCall) {
        val active = speaking || tts?.isSpeaking == true
        call.resolve(JSObject().put("speaking", active))
    }

    @PluginMethod
    fun listen(call: PluginCall) {
        if (getPermissionState(MIC_ALIAS) != PermissionState.GRANTED) {
            requestPermissionForAlias(MIC_ALIAS, call, "completeListen")
        } else {
            beginListen(call)
        }
    }

    @PermissionCallback
    private fun completeListen(call: PluginCall) {
        if (getPermissionState(MIC_ALIAS) == PermissionState.GRANTED) {
            beginListen(call)
        } else {
            call.reject("microphone denied")
        }
    }

    private fun ensureTts() {
        if (tts != null) return
        if (ttsFailed) ttsFailed = false
        try {
            val enginePackage = preferredTtsEnginePackage()
            val engine = if (enginePackage.isNullOrBlank()) {
                TextToSpeech(context.applicationContext, this)
            } else {
                TextToSpeech(context.applicationContext, this, enginePackage)
            }
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String) {
                    mainHandler.post { speaking = true }
                }

                override fun onDone(utteranceId: String) {
                    mainHandler.post {
                        speaking = false
                        releaseGuidanceFocus()
                    }
                }

                @Suppress("OVERRIDE_DEPRECATION")
                override fun onError(utteranceId: String) {
                    mainHandler.post {
                        speaking = false
                        releaseGuidanceFocus()
                    }
                }

                override fun onError(utteranceId: String, errorCode: Int) {
                    mainHandler.post {
                        speaking = false
                        releaseGuidanceFocus()
                    }
                }
            })
            engine.setAudioAttributes(guidanceAudioAttributes())
            tts = engine
            mainHandler.removeCallbacks(ttsInitTimeoutRunnable)
            mainHandler.postDelayed(ttsInitTimeoutRunnable, 10_000)
        } catch (_: Exception) {
            ttsFailed = true
        }
    }

    private fun preferredTtsEnginePackage(): String? {
        val configured = try {
            Settings.Secure.getString(context.contentResolver, "tts_default_synth")
        } catch (_: Exception) {
            null
        }
        if (!configured.isNullOrBlank()) return configured
        return try {
            val intent = Intent("android.intent.action.TTS_SERVICE")
            context.packageManager.queryIntentServices(intent, 0)
                .firstOrNull()
                ?.serviceInfo
                ?.packageName
        } catch (_: Exception) {
            null
        }
    }

    private fun guidanceAudioAttributes(): AudioAttributes {
        return AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
    }

    private fun requestGuidanceFocus() {
        if (audioFocusHeld) return
        val audioManager = context.getSystemService(AudioManager::class.java) ?: return
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(guidanceAudioAttributes())
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener(audioFocusListener)
                .build()
            audioFocusRequest = request
            audioManager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        } else {
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(
                audioFocusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK,
            ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
        audioFocusHeld = granted
    }

    private fun releaseGuidanceFocus() {
        if (!audioFocusHeld) return
        val audioManager = context.getSystemService(AudioManager::class.java)
        if (audioManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                audioManager.abandonAudioFocus(audioFocusListener)
            }
        }
        audioFocusHeld = false
        audioFocusRequest = null
    }

    private fun deliverSpeak(pending: PendingSpeak) {
        val engine = tts
        if (engine == null || !ttsReady) {
            pending.call.reject("text-to-speech unavailable")
            return
        }
        val engineBusy = speaking || engine.isSpeaking
        if (engineBusy && pending.interrupt) {
            try {
                engine.stop()
            } catch (_: Exception) {
            }
            speaking = false
        } else if (engineBusy) {
            pending.call.resolve(JSObject().put("spoke", false).put("reason", "busy"))
            return
        }

        val locale = pending.language?.let { Locale.forLanguageTag(it) } ?: Locale.US
        val availability = engine.setLanguage(locale)
        if (availability == TextToSpeech.LANG_MISSING_DATA || availability == TextToSpeech.LANG_NOT_SUPPORTED) {
            engine.language = Locale.getDefault()
        }
        engine.setPitch(if (pending.preferDownloadedVoice) 1.0f else 1.03f)
        val normalizedRate = if (pending.rate <= 0.75) pending.rate / 0.5 else pending.rate
        engine.setSpeechRate(normalizedRate.toFloat().coerceIn(0.7f, 1.35f))

        utteranceSerial += 1
        val utteranceId = "stormpath-speech-$utteranceSerial"
        val queueMode = if (pending.interrupt) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        requestGuidanceFocus()
        val result = engine.speak(pending.text, queueMode, null, utteranceId)
        if (result == TextToSpeech.SUCCESS) {
            speaking = true
            pending.call.resolve(JSObject().put("spoke", true))
        } else if (pending.retriesRemaining > 0) {
            /* Android can report TTS init success one beat before the engine connection is
             * fully usable, especially after a cold Google TTS start. Keep the call alive
             * briefly instead of teaching the web layer about that platform race. */
            mainHandler.postDelayed({
                if (ttsReady && tts === engine) {
                    deliverSpeak(pending.copy(retriesRemaining = pending.retriesRemaining - 1))
                } else {
                    releaseGuidanceFocus()
                    pending.call.resolve(JSObject().put("spoke", false).put("reason", "error"))
                }
            }, 275)
        } else {
            releaseGuidanceFocus()
            pending.call.resolve(JSObject().put("spoke", false).put("reason", "error"))
        }
    }

    private fun beginListen(call: PluginCall) {
        mainHandler.post {
            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                call.reject("speech recognition unavailable")
                return@post
            }
            finishListen("")
            val recognition = SpeechRecognizer.createSpeechRecognizer(context.applicationContext)
            recognizer = recognition
            activeListenCall = call
            listenFinished = false
            latestListenText = ""
            listenStartedAt = SystemClock.elapsedRealtime()
            lastHeardAt = listenStartedAt

            recognition.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) = Unit
                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit
                override fun onEndOfSpeech() = Unit

                override fun onError(error: Int) {
                    finishListen(latestListenText)
                }

                override fun onResults(results: Bundle?) {
                    rememberRecognitionText(results)
                    finishListen(latestListenText)
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    rememberRecognitionText(partialResults)
                }

                override fun onEvent(eventType: Int, params: Bundle?) = Unit
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            try {
                recognition.startListening(intent)
                mainHandler.postDelayed(listenPauseRunnable, 350)
            } catch (_: Exception) {
                finishListen("")
            }
        }
    }

    private fun rememberRecognitionText(bundle: Bundle?) {
        val matches = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
        val text = matches.firstOrNull()?.trim().orEmpty()
        if (text.isNotEmpty() && text != latestListenText) {
            latestListenText = text
            lastHeardAt = SystemClock.elapsedRealtime()
        }
    }

    private fun finishListen(text: String) {
        if (listenFinished) return
        listenFinished = true
        mainHandler.removeCallbacks(listenPauseRunnable)
        val call = activeListenCall
        activeListenCall = null
        val recognition = recognizer
        recognizer = null
        if (recognition != null) {
            mainHandler.post {
                try {
                    recognition.stopListening()
                } catch (_: Exception) {
                }
                try {
                    recognition.destroy()
                } catch (_: Exception) {
                }
            }
        }
        call?.resolve(JSObject().put("text", text.trim()))
    }
}
