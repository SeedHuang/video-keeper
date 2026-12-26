package com.keeper.ui.pages

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** 二级页参数：压在页签宿主之上，不再另起 Activity。 */
data class SecondaryPage(
    val route: PageRoute,
    val ipId: String = "",
    val albumId: String = "",
    val query: String = "",
    val scope: String = "all",
    val audiobook: Boolean = false,
)

/**
 * 单页宿主内唯一导航状态：
 * 五个底部导航项是同一页面的五个区域（只切内容不换页面）；二级页在区域内覆盖，返回即弹栈。
 */
object AppNavigator {
    private val _tab = MutableStateFlow(NavTab.HOME)
    val tab: StateFlow<NavTab> = _tab
    private val _stack = MutableStateFlow<List<SecondaryPage>>(emptyList())
    val stack: StateFlow<List<SecondaryPage>> = _stack

    fun resetTo(tab: NavTab) {
        _tab.value = tab
        _stack.value = emptyList()
    }

    fun switchTab(tab: NavTab) {
        _tab.value = tab
        _stack.value = emptyList()
    }

    fun push(page: SecondaryPage) {
        val current = _stack.value
        val top = current.lastOrNull()
        // 详情页里切集：替换栈顶，不叠一层同类型详情
        val replace = top != null && top.route == page.route &&
            (page.route == PageRoute.VIDEO_DETAIL || page.route == PageRoute.SOUND_DETAIL)
        _stack.value = if (replace) current.dropLast(1) + page else current + page
    }

    fun pop(): Boolean {
        val current = _stack.value
        if (current.isEmpty()) return false
        _stack.value = current.dropLast(1)
        return true
    }
}
