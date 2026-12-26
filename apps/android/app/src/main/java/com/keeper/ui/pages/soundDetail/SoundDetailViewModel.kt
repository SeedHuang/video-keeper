package com.keeper.ui.pages.soundDetail

import com.keeper.library.DetailPageData
import com.keeper.library.LibraryService
import com.keeper.player.OpenResult
import com.keeper.player.PlayerController
import com.keeper.player.PlayerScreenState
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 音频详情：音乐封面旋转、有声书封面不转且倍速五档常驻 */
class SoundDetailViewModel(
    private val library: LibraryService,
    private val player: PlayerController,
    private val ipId: String,
    private val filePath: String? = null,
    val audiobook: Boolean = false,
    private val uriForPath: (String) -> String = { it },
) {
    val store = PageStore<DetailPageData>()
    val state: PageState<DetailPageData> get() = store.state
    private var mediaPath: String? = null

    /** 倍速档位：有声书五档（无 0.5×），音乐六档 */
    val screen: PlayerScreenState = PlayerScreenState(audiobook = audiobook)

    suspend fun load() {
        store.loading()
        try {
            val detail = library.getDetail(ipId)
            if (detail == null) {
                store.empty(PageTexts.RECORDS_EMPTY)
            } else {
                mediaPath = detail.materials.firstOrNull { it.kind == "audio" || it.kind == "track" }?.path
                    ?: detail.materials.firstOrNull()?.path
                store.success(detail)
            }
        } catch (_: Exception) {
            store.failure()
        }
    }

    suspend fun play(): OpenResult? {
        val detail = store.lastData ?: return null
        val uri = filePath ?: run {
            val path = mediaPath ?: library.getMaterials(ipId).firstOrNull()?.path ?: return null
            uriForPath(path)
        }
        return player.open(ipId, uri, detail.hero.title)
    }

    fun selectSpeed(value: Float): Float = player.setSpeed(screen.speed.select(value))
}
