package com.keeper.ui.pages

import android.app.Activity
import android.content.Context
import android.content.Intent
import com.keeper.auth.LoginActivity
import com.keeper.library.CardVM
import com.keeper.ui.sync.SyncCenterActivity

/** 页面跳转唯一入口：不直接在各页拼 Intent */
object PageNav {

    fun open(context: Context, route: PageRoute, ipId: String? = null, albumId: String? = null, query: String? = null, scope: String? = null, audiobook: Boolean = false) {
        val intent = Intent(context, PageHostActivity::class.java).putExtra(PageHostActivity.EXTRA_ROUTE, route.name)
        if (ipId != null) intent.putExtra(PageHostActivity.EXTRA_IP_ID, ipId)
        if (albumId != null) intent.putExtra(PageHostActivity.EXTRA_ALBUM_ID, albumId)
        if (query != null) intent.putExtra(PageHostActivity.EXTRA_QUERY, query)
        if (scope != null) intent.putExtra(PageHostActivity.EXTRA_SCOPE, scope)
        if (audiobook) intent.putExtra(PageHostActivity.EXTRA_AUDIOBOOK, true)
        context.startActivity(intent)
        if (context is Activity) context.finish()
    }

    fun openCard(context: Context, card: CardVM) {
        when (card.kind) {
            "season", "album" -> open(context, PageRoute.ALBUM, albumId = card.id)
            "music", "audiobook" -> open(context, PageRoute.SOUND_DETAIL, ipId = card.id, audiobook = card.kind == "audiobook")
            else -> open(context, PageRoute.VIDEO_DETAIL, ipId = card.id)
        }
    }

    fun switchTab(context: Context, tab: NavTab) {
        when (tab) {
            NavTab.SYNC -> {
                context.startActivity(Intent(context, SyncCenterActivity::class.java))
                if (context is Activity) context.finish()
            }
            NavTab.SETTINGS -> {
                context.startActivity(
                    Intent(context, LoginActivity::class.java).putExtra(LoginActivity.EXTRA_FROM, LoginActivity.FROM_SETTINGS),
                )
                if (context is Activity) context.finish()
            }
            else -> {
                val route = PageScaffold.routeOf(tab) ?: PageRoute.HOME
                open(context, route)
            }
        }
    }
}
