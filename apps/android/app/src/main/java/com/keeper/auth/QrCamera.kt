package com.keeper.auth

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.hardware.Camera
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer

/**
 * 页内取景：旧版 Camera API + ZXing 连续取帧，只解 QR 码，拿到一条即回调。
 * 登录页与「扫码授权电脑」共用，不跳系统相机。
 */
@Composable
internal fun QrCameraPreview(
    modifier: Modifier = Modifier,
    torchOn: Boolean = false,
    onDecoded: (String) -> Unit,
) {
    val latestDecoded by rememberUpdatedState(onDecoded)
    var viewRef by remember { mutableStateOf<QrPreviewView?>(null) }
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            QrPreviewView(ctx) { text -> latestDecoded(text) }.apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                )
            }.also { viewRef = it }
        },
        update = { view -> view.setTorch(torchOn) },
    )
    DisposableEffect(Unit) {
        onDispose { viewRef?.release() }
    }
}

@SuppressLint("ViewConstructor", "MissingPermission")
internal class QrPreviewView(context: Context, private val onDecoded: (String) -> Unit) :
    SurfaceView(context), SurfaceHolder.Callback, Camera.PreviewCallback {

    private var camera: Camera? = null
    private var previewWidth = 0
    private var previewHeight = 0
    private var decoding = false
    private var torch = false
    private val thread = HandlerThread("keeper-qr-scan").apply { start() }
    private val worker = Handler(thread.looper)
    private val main = Handler(Looper.getMainLooper())
    private val reader = MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                DecodeHintType.TRY_HARDER to true,
            ),
        )
    }

    init {
        holder.addCallback(this)
    }

    fun setTorch(on: Boolean) {
        if (torch == on) return
        torch = on
        val cam = camera ?: return
        runCatching {
            val params = cam.parameters
            params.flashMode = if (on) Camera.Parameters.FLASH_MODE_TORCH else Camera.Parameters.FLASH_MODE_OFF
            cam.parameters = params
        }
    }

    fun release() {
        camera?.let { cam ->
            runCatching {
                cam.setPreviewCallbackWithBuffer(null)
                cam.stopPreview()
                cam.release()
            }
        }
        camera = null
        thread.quitSafely()
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        val cam = runCatching { Camera.open() }.getOrNull() ?: return
        camera = cam
        val params = cam.parameters
        val sizes = params.supportedPreviewSizes
        val target = sizes.minByOrNull { kotlin.math.abs(it.width - 1280) + kotlin.math.abs(it.height - 960) }
            ?: sizes.first()
        previewWidth = target.width
        previewHeight = target.height
        params.setPreviewSize(previewWidth, previewHeight)
        params.previewFormat = ImageFormat.NV21
        if (torch && params.supportedFlashModes?.contains(Camera.Parameters.FLASH_MODE_TORCH) == true) {
            params.flashMode = Camera.Parameters.FLASH_MODE_TORCH
        }
        val focusModes = params.supportedFocusModes
        if (focusModes != null && focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
            params.focusMode = Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE
        }
        cam.parameters = params
        cam.setPreviewDisplay(holder)
        cam.setDisplayOrientation(90)
        val bufferSize = previewWidth * previewHeight * ImageFormat.getBitsPerPixel(ImageFormat.NV21) / 8
        cam.addCallbackBuffer(ByteArray(bufferSize))
        cam.setPreviewCallbackWithBuffer(this)
        cam.startPreview()
    }

    override fun onPreviewFrame(data: ByteArray?, cam: Camera?) {
        if (data == null || decoding) return
        decoding = true
        val copy = data.copyOf()
        val width = previewWidth
        val height = previewHeight
        worker.post {
            try {
                if (width > 0 && height > 0) {
                    val source = PlanarYUVLuminanceSource(copy, width, height, 0, 0, width, height, false)
                    val bitmap = BinaryBitmap(HybridBinarizer(source))
                    val text = reader.decodeWithState(bitmap).text
                    if (!text.isNullOrBlank()) main.post { if (camera != null) onDecoded(text) }
                }
            } catch (_: Exception) {
                // 帧里没有二维码：忽略，继续下一帧
            } finally {
                reader.reset()
                decoding = false
                cam?.addCallbackBuffer(copy)
            }
        }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {}

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        camera?.let { cam ->
            cam.setPreviewCallbackWithBuffer(null)
            cam.stopPreview()
            cam.release()
        }
        camera = null
    }
}
