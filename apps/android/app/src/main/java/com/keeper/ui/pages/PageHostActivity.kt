package com.keeper.ui.pages

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/**
 * 九页单 Activity 多路由宿主：本轮只落骨架（页名 + 该页空态文案），
 * 内容接线在后续 Task 完成；页面不碰数据表，只经 ViewModel 调服务。
 */
class PageHostActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val route = routeFrom(intent.getStringExtra(EXTRA_ROUTE))
        setContent {
            Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
                Text(text = route.title)
                Text(text = PageScaffold.emptyTextFor(route))
            }
        }
    }

    companion object {
        const val EXTRA_ROUTE = "keeper.route"

        fun routeFrom(name: String?): PageRoute =
            PageRoute.entries.firstOrNull { it.name == name } ?: PageRoute.HOME
    }
}
