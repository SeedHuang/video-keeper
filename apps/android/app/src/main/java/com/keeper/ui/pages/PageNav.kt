package com.keeper.ui.pages

import android.content.Context
import com.keeper.library.CardVM

/** 页面跳转唯一入口：只更新宿主内的导航状态，不直接在各页拼 Intent。 */
object PageNav {

    fun open(
        context: Context,
        route: PageRoute,
        ipId: String? = null,
        albumId: String? = null,
        query: String? = null,
        scope: String? = null,
        audiobook: Boolean = false,
    ) {
        when (route) {
            PageRoute.HOME -> AppNavigator.switchTab(NavTab.HOME)
            PageRoute.VIDEO_HOME -> AppNavigator.switchTab(NavTab.VIDEO)
            PageRoute.SOUND_HOME -> AppNavigator.switchTab(NavTab.SOUND)
            else -> AppNavigator.push(
                SecondaryPage(
                    route = route,
                    ipId = ipId.orEmpty(),
                    albumId = albumId.orEmpty(),
                    query = query.orEmpty(),
                    scope = scope ?: "all",
                    audiobook = audiobook,
                ),
            )
        }
    }

    fun openCard(context: Context, card: CardVM) {
        when (card.kind) {
            "season", "album" -> open(context, PageRoute.ALBUM, albumId = card.id)
            "music", "audiobook" -> open(context, PageRoute.SOUND_DETAIL, ipId = card.id, audiobook = card.kind == "audiobook")
            else -> open(context, PageRoute.VIDEO_DETAIL, ipId = card.id)
        }
    }

    fun switchTab(context: Context, tab: NavTab) {
        AppNavigator.switchTab(tab)
    }

    fun back(): Boolean = AppNavigator.pop()
}
