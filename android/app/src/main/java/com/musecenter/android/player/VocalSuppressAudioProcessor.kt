package com.musecenter.android.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.PI
import kotlin.math.exp

/**
 * Lock-free control bus for the real-time client-side DSP vocal suppressor fallback
 * (used when KuGou dual-track MKV is unavailable, e.g. local/indie recordings).
 */
object VocalMixControl {
    @Volatile
    var dspEnabled: Boolean = false

    /** 0.0f = max vocal suppression (backing only), 0.25f = guide vocal, 1.0f = full original. */
    @Volatile
    var vocalRatio: Float = 0.25f

    fun reset() {
        dspEnabled = false
        vocalRatio = 0.25f
    }
}

/**
 * 3-band bass-protected Mid/Side real-time stereo vocal suppressor:
 * - Preserves low bass (< 180 Hz) 100% so kick drums & bass stay punchy
 * - Attenuates center-panned vocal band (180 Hz .. 4.8 kHz) proportionally to VocalMixControl.vocalRatio
 * - Preserves upper shimmer (> 4.8 kHz) & gently compensates stereo side loudness
 * - Zero-copy passthrough when dspEnabled == false
 */
@OptIn(UnstableApi::class)
class VocalSuppressAudioProcessor : BaseAudioProcessor() {

    private var sampleRate: Int = 44_100
    private var channelCount: Int = 2
    private var alphaLow: Float = 0.025f
    private var alphaHigh: Float = 0.50f

    // 1st-order low-pass filter states for L & R channels
    private var lpLowL = 0f
    private var lpLowR = 0f
    private var lpHighL = 0f
    private var lpHighR = 0f

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT || inputAudioFormat.channelCount != 2) {
            return AudioProcessor.AudioFormat.NOT_SET
        }
        sampleRate = inputAudioFormat.sampleRate.coerceAtLeast(8_000)
        channelCount = inputAudioFormat.channelCount
        alphaLow = (1.0 - exp(-2.0 * PI * 180.0 / sampleRate)).toFloat().coerceIn(0.001f, 0.5f)
        alphaHigh = (1.0 - exp(-2.0 * PI * 4800.0 / sampleRate)).toFloat().coerceIn(0.05f, 0.95f)
        return inputAudioFormat
    }

    override fun onFlush() {
        lpLowL = 0f
        lpLowR = 0f
        lpHighL = 0f
        lpHighR = 0f
    }

    override fun onReset() {
        onFlush()
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        if (remaining <= 0) return

        val out = replaceOutputBuffer(remaining)
        if (!VocalMixControl.dspEnabled || channelCount != 2) {
            out.put(inputBuffer)
            out.flip()
            return
        }

        val vocalGain = VocalMixControl.vocalRatio.coerceIn(0f, 1f)
        // Slight stereo side loudness boost as center vocals are attenuated
        val sideBoost = 1.0f + (1.0f - vocalGain) * 0.36f
        val aLow = alphaLow
        val aHigh = alphaHigh

        val frames = remaining / 4 // 2 channels * 2 bytes (PCM 16-bit)
        for (i in 0 until frames) {
            val rawL = inputBuffer.short.toFloat() / 32768f
            val rawR = inputBuffer.short.toFloat() / 32768f

            // Split into 3 bands: bass (<180Hz), vocal mid-band (180Hz..4.8kHz), air (>4.8kHz)
            lpLowL += aLow * (rawL - lpLowL)
            lpLowR += aLow * (rawR - lpLowR)
            lpHighL += aHigh * (rawL - lpHighL)
            lpHighR += aHigh * (rawR - lpHighR)

            val bassL = lpLowL
            val bassR = lpLowR
            val vocL = lpHighL - lpLowL
            val vocR = lpHighR - lpLowR
            val airL = rawL - lpHighL
            val airR = rawR - lpHighR

            val mid = (vocL + vocR) * 0.5f
            val side = (vocL - vocR) * 0.5f
            val keptMid = mid * vocalGain
            val keptSide = side * sideBoost

            val outL = (bassL + keptMid + keptSide + airL * 0.88f).coerceIn(-0.999f, 0.999f)
            val outR = (bassR + keptMid - keptSide + airR * 0.88f).coerceIn(-0.999f, 0.999f)

            out.putShort((outL * 32767f).toInt().toShort())
            out.putShort((outR * 32767f).toInt().toShort())
        }
        // Copy any trailing odd bytes (should not happen for aligned 16-bit stereo PCM)
        while (inputBuffer.hasRemaining()) {
            out.put(inputBuffer.get())
        }
        out.flip()
    }
}
