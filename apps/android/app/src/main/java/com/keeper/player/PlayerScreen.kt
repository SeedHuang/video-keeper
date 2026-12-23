package com.keeper.player

/**
 * 播放页手势层：只做进度 / 亮度 / 音量三项拖拽判定与「松手才 seek」，
 * 长按与连击本轮不注册（Q-8）。全屏只走按钮，捏合不做。
 */
enum class GestureAxis { PROGRESS, BRIGHTNESS, VOLUME }

data class GestureInput(
    val startXPx: Float,
    val dx: Float,
    val dy: Float,
    val basePositionMs: Long,
    val baseLevelPercent: Int,
    val durationMs: Long,
    val screenWidthPx: Float,
    val viewHeightPx: Float,
)

/**
 * 一次手势的判定结果：拖动中只给 `seekPreviewMs`（出气泡），
 * `commit = true` 的那一次才是松手，此时才允许 seek。
 */
data class GestureResult(
    val axis: GestureAxis,
    val seekPreviewMs: Long?,
    val levelPercent: Int?,
    val commit: Boolean,
)

object PlayerGestures {

    /** 横滑严格大于竖滑才算进度；平局按起始半屏分流（左亮度 / 右音量） */
    fun resolve(input: GestureInput, commit: Boolean): GestureResult = when (val axis = axisOf(input)) {
        GestureAxis.PROGRESS -> GestureResult(
            axis = axis,
            seekPreviewMs = seekTarget(input),
            levelPercent = null,
            commit = commit,
        )
        GestureAxis.BRIGHTNESS, GestureAxis.VOLUME -> GestureResult(
            axis = axis,
            seekPreviewMs = null,
            levelPercent = levelPercent(input),
            commit = commit,
        )
    }

    fun axisOf(input: GestureInput): GestureAxis = when {
        kotlin.math.abs(input.dx) > kotlin.math.abs(input.dy) -> GestureAxis.PROGRESS
        input.startXPx < input.screenWidthPx / 2f -> GestureAxis.BRIGHTNESS
        else -> GestureAxis.VOLUME
    }

    /** 整屏宽度的横滑等于整段时长；越界夹到 `[0, durationMs]` */
    fun seekTarget(input: GestureInput): Long {
        if (input.durationMs <= 0L || input.screenWidthPx <= 0f) return 0L
        val delta = (input.dx / input.screenWidthPx * input.durationMs).toLong()
        return (input.basePositionMs + delta).coerceIn(0L, input.durationMs)
    }

    /** 整屏高度的竖滑等于 100%；上滑加、下滑减，夹到 `0..100` */
    fun levelPercent(input: GestureInput): Int {
        if (input.viewHeightPx <= 0f) return input.baseLevelPercent.coerceIn(0, 100)
        val delta = (-(input.dy) / input.viewHeightPx * 100).toInt()
        return (input.baseLevelPercent + delta).coerceIn(0, 100)
    }
}

/** 倍速离散档位：视频六档、有声书五档（无 0.5×） */
class SpeedState(private val levels: List<Float> = VIDEO_LEVELS) {

    var current: Float = NORMAL_SPEED
        private set

    /** 循环切到下一档，从 2.0× 回到 0.5×（有声书回到 0.75×） */
    fun next(): Float {
        val index = levels.indexOf(current)
        current = if (index < 0) levels.first() else levels[(index + 1) % levels.size]
        return current
    }

    /** 只接受离散档位：给一个不在表里的值就夹到最近档 */
    fun select(value: Float): Float {
        current = levels.minByOrNull { kotlin.math.abs(it - value) } ?: NORMAL_SPEED
        return current
    }

    /** 页面退出重建时回 1.0×，页面存活期间不自动重置 */
    fun reset(): Float {
        current = NORMAL_SPEED
        return current
    }

    companion object {
        const val NORMAL_SPEED = 1.0f
        val VIDEO_LEVELS = listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 2.0f)
        val AUDIOBOOK_LEVELS = listOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f)
    }
}

/** 播放页的一屏状态：倍速档位 + 是否横屏全屏（只由按钮切） */
class PlayerScreenState(audiobook: Boolean = false) {
    val speed = SpeedState(if (audiobook) SpeedState.AUDIOBOOK_LEVELS else SpeedState.VIDEO_LEVELS)

    var landscape: Boolean = false
        private set

    fun toggleFullscreen(): Boolean {
        landscape = !landscape
        return landscape
    }

    fun onBack(): Boolean {
        landscape = false
        return landscape
    }
}
