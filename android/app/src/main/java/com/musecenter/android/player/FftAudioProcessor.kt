package com.musecenter.android.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.*

data class AudioVisualizerFrame(
    val spectrum: FloatArray = FloatArray(60),
    val waveform: FloatArray = FloatArray(64),
    val energy: Float = 0f,
    val timestampMs: Long = 0L
)

object VisualizerBus {
    private val _frame = MutableStateFlow(AudioVisualizerFrame())
    val frame: StateFlow<AudioVisualizerFrame> = _frame.asStateFlow()

    internal fun publish(frame: AudioVisualizerFrame) {
        _frame.value = frame
    }

    fun reset() {
        _frame.value = AudioVisualizerFrame()
    }
}

/**
 * Real-time PCM audio tap for ExoPlayer.
 * Computes 60 log-spaced FFT spectrum bars and 64-point oscilloscope waveform directly from
 * decoded PCM audio without requiring RECORD_AUDIO permission or CORS headers.
 */
@OptIn(UnstableApi::class)
class FftAudioProcessor : BaseAudioProcessor() {

    companion object {
        private const val FFT_SIZE = 256
        private const val BAND_COUNT = 60
        private const val WAVE_COUNT = 64
        private const val MIN_EMIT_INTERVAL_MS = 30L
    }

    private val ringBuffer = FloatArray(FFT_SIZE)
    private var ringCursor = 0
    private val real = FloatArray(FFT_SIZE)
    private val imag = FloatArray(FFT_SIZE)
    private val hann = FloatArray(FFT_SIZE) { i ->
        (0.5 * (1.0 - cos(2.0 * PI * i / (FFT_SIZE - 1)))).toFloat()
    }
    private val smoothedBands = FloatArray(BAND_COUNT)
    private var lastEmitMs = 0L

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        return if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) {
            inputAudioFormat
        } else {
            AudioProcessor.AudioFormat.NOT_SET
        }
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        if (remaining == 0) return

        val output = replaceOutputBuffer(remaining)
        val duplicate = inputBuffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
        output.put(inputBuffer)
        output.flip()

        val channels = max(1, inputAudioFormat.channelCount)
        val frameBytes = channels * 2
        val totalFrames = remaining / frameBytes
        if (totalFrames <= 0) return

        // Stride-sample into our 256-sample rolling buffer for low overhead
        val stride = max(1, totalFrames / 128)
        var frameIdx = 0
        while (frameIdx < totalFrames) {
            val bytePos = duplicate.position() + frameIdx * frameBytes
            if (bytePos + frameBytes <= duplicate.limit()) {
                var sum = 0f
                for (ch in 0 until channels) {
                    sum += duplicate.getShort(bytePos + ch * 2) / 32768f
                }
                ringBuffer[ringCursor] = sum / channels
                ringCursor = (ringCursor + 1) % FFT_SIZE
            }
            frameIdx += stride
        }

        val now = System.currentTimeMillis()
        if (now - lastEmitMs >= MIN_EMIT_INTERVAL_MS) {
            lastEmitMs = now
            computeAndPublish(now)
        }
    }

    private fun computeAndPublish(nowMs: Long) {
        val wave = FloatArray(WAVE_COUNT)
        val step = FFT_SIZE / WAVE_COUNT
        for (i in 0 until FFT_SIZE) {
            val sample = ringBuffer[(ringCursor + i) % FFT_SIZE]
            real[i] = sample * hann[i]
            imag[i] = 0f
            if (i % step == 0 && i / step < WAVE_COUNT) {
                wave[i / step] = sample.coerceIn(-1f, 1f)
            }
        }

        fft(real, imag)

        val half = FFT_SIZE / 2
        val bands = FloatArray(BAND_COUNT)
        var energyAcc = 0f
        for (b in 0 until BAND_COUNT) {
            // Logarithmic frequency mapping across bins 1..half-1
            val startF = (half - 1).toDouble().pow(b.toDouble() / BAND_COUNT).toInt().coerceIn(1, half - 1)
            val endF = (half - 1).toDouble().pow((b + 1).toDouble() / BAND_COUNT).toInt().coerceIn(startF, half - 1)
            var peak = 0f
            for (k in startF..endF) {
                val mag = hypot(real[k], imag[k])
                if (mag > peak) peak = mag
            }
            // Convert magnitude to smooth perceptual 0..1 bar height
            val normalized = (ln(1f + peak * 2.4f) / 3.4f).coerceIn(0f, 1f)
            val prev = smoothedBands[b]
            val next = if (normalized > prev) {
                prev * 0.35f + normalized * 0.65f
            } else {
                prev * 0.78f + normalized * 0.22f
            }
            smoothedBands[b] = next
            bands[b] = next
            if (b < 24) energyAcc += next
        }

        VisualizerBus.publish(
            AudioVisualizerFrame(
                spectrum = bands,
                waveform = wave,
                energy = (energyAcc / 24f).coerceIn(0f, 1f),
                timestampMs = nowMs
            )
        )
    }

    override fun onReset() {
        ringBuffer.fill(0f)
        smoothedBands.fill(0f)
        ringCursor = 0
        VisualizerBus.reset()
    }

    private fun fft(re: FloatArray, im: FloatArray) {
        val n = re.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                val tr = re[i]; re[i] = re[j]; re[j] = tr
                val ti = im[i]; im[i] = im[j]; im[j] = ti
            }
        }
        var len = 2
        while (len <= n) {
            val ang = (-2.0 * PI / len).toFloat()
            val wlenRe = cos(ang)
            val wlenIm = sin(ang)
            var i = 0
            while (i < n) {
                var wRe = 1f
                var wIm = 0f
                val halfLen = len shr 1
                for (k in 0 until halfLen) {
                    val uRe = re[i + k]
                    val uIm = im[i + k]
                    val vRe = re[i + k + halfLen] * wRe - im[i + k + halfLen] * wIm
                    val vIm = re[i + k + halfLen] * wIm + im[i + k + halfLen] * wRe
                    re[i + k] = uRe + vRe
                    im[i + k] = uIm + vIm
                    re[i + k + halfLen] = uRe - vRe
                    im[i + k + halfLen] = uIm - vIm
                    val nextWRe = wRe * wlenRe - wIm * wlenIm
                    wIm = wRe * wlenIm + wIm * wlenRe
                    wRe = nextWRe
                }
                i += len
            }
            len = len shl 1
        }
    }
}
