package com.keeper.ui.pages

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import com.keeper.ui.theme.KeeperTheme
import com.keeper.ui.wiring.KeeperAppGraph

/**
 * 九页单 Activity 多路由宿主：页面只经 ViewModel 调服务，播放器由装配图提供同一实例。
 */
class PageHostActivity : ComponentActivity() {
    private lateinit var graph: KeeperAppGraph

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        graph = KeeperAppGraph(applicationContext)
        val route = routeFrom(intent.getStringExtra(EXTRA_ROUTE))
        val ipId = intent.getStringExtra(EXTRA_IP_ID).orEmpty()
        val albumId = intent.getStringExtra(EXTRA_ALBUM_ID).orEmpty()
        val query = intent.getStringExtra(EXTRA_QUERY).orEmpty()
        val scope = intent.getStringExtra(EXTRA_SCOPE) ?: "all"
        val audiobook = intent.getBooleanExtra(EXTRA_AUDIOBOOK, false)
        setContent {
            KeeperTheme {
                BackHandler(enabled = route != PageRoute.HOME) {
                    if (route == PageRoute.VIDEO_HOME || route == PageRoute.SOUND_HOME) {
                        PageNav.open(this@PageHostActivity, PageRoute.HOME)
                    } else if (isTaskRoot) {
                        PageNav.open(this@PageHostActivity, PageRoute.HOME)
                    } else {
                        finish()
                    }
                }
                when (route) {
                    PageRoute.HOME -> HomeScreen(graph, route)
                    PageRoute.VIDEO_HOME -> VideoHomeScreen(graph, route)
                    PageRoute.SOUND_HOME -> SoundHomeScreen(graph, route)
                    PageRoute.VIDEO_DETAIL -> VideoDetailRoute(graph, ipId)
                    PageRoute.SOUND_DETAIL -> SoundDetailRoute(graph, ipId, audiobook)
                    PageRoute.ALBUM -> AlbumRoute(graph, albumId)
                    PageRoute.SEARCH -> SearchScreen(graph, scope)
                    PageRoute.SEARCH_RESULT -> SearchResultScreen(graph, query, scope)
                    PageRoute.RECORDS -> RecordsScreen(graph)
                }
            }
        }
    }

    override fun onDestroy() {
        if (::graph.isInitialized) graph.close()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_ROUTE = "keeper.route"
        const val EXTRA_IP_ID = "keeper.ipId"
        const val EXTRA_ALBUM_ID = "keeper.albumId"
        const val EXTRA_QUERY = "keeper.query"
        const val EXTRA_SCOPE = "keeper.scope"
        const val EXTRA_AUDIOBOOK = "keeper.audiobook"

        fun routeFrom(name: String?): PageRoute =
            PageRoute.entries.firstOrNull { it.name == name } ?: PageRoute.HOME
    }
}
