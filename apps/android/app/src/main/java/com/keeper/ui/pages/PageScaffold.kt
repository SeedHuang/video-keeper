package com.keeper.ui.pages

/** 九页路由：一级三页有底部导航，其余二级页不渲染 */
enum class PageRoute(val title: String) {
    HOME("首页"),
    VIDEO_HOME("视频"),
    SOUND_HOME("音频"),
    VIDEO_DETAIL("视频详情"),
    SOUND_DETAIL("音频详情"),
    ALBUM("专辑"),
    SEARCH("搜索"),
    SEARCH_RESULT("搜索结果"),
    RECORDS("播放记录"),
}

/** 底部导航固定五项：首页 / 视频 / 音频 / 同步 / 设置 */
enum class NavTab(val key: String, val label: String) {
    HOME("home", "首页"),
    VIDEO("video", "视频"),
    SOUND("sound", "音频"),
    SYNC("sync", "同步"),
    SETTINGS("settings", "设置"),
}

object PageScaffold {

    val BOTTOM_TABS: List<NavTab> = listOf(NavTab.HOME, NavTab.VIDEO, NavTab.SOUND, NavTab.SYNC, NavTab.SETTINGS)

    /** 二级页（两个详情 / 聚合 / 搜索 / 结果 / 记录）不渲染底部导航 */
    fun showsBottomNav(route: PageRoute): Boolean = when (route) {
        PageRoute.HOME, PageRoute.VIDEO_HOME, PageRoute.SOUND_HOME -> true
        else -> false
    }

    fun selectedTab(route: PageRoute): NavTab? = when (route) {
        PageRoute.HOME -> NavTab.HOME
        PageRoute.VIDEO_HOME -> NavTab.VIDEO
        PageRoute.SOUND_HOME -> NavTab.SOUND
        else -> null
    }

    /** 「同步」项与同步任务状态同源：跑时旋转、暂停时静止 */
    fun syncTabSpinning(taskRunning: Boolean): Boolean = taskRunning

    fun routeOf(tab: NavTab): PageRoute? = when (tab) {
        NavTab.HOME -> PageRoute.HOME
        NavTab.VIDEO -> PageRoute.VIDEO_HOME
        NavTab.SOUND -> PageRoute.SOUND_HOME
        NavTab.SYNC, NavTab.SETTINGS -> null
    }

    /** 每页的空态文案：接内容之前先按页给字，避免空白屏 */
    fun emptyTextFor(route: PageRoute): String = when (route) {
        PageRoute.HOME -> PageTexts.HOME_EMPTY
        PageRoute.VIDEO_HOME -> PageTexts.VIDEO_HOME_EMPTY
        PageRoute.SOUND_HOME -> PageTexts.SOUND_HOME_EMPTY
        PageRoute.ALBUM -> PageTexts.ALBUM_EMPTY
        PageRoute.RECORDS -> PageTexts.RECORDS_EMPTY
        PageRoute.SEARCH, PageRoute.SEARCH_RESULT -> PageTexts.searchResultEmpty("")
        PageRoute.VIDEO_DETAIL, PageRoute.SOUND_DETAIL -> PageTexts.ERROR_HINT
    }
}
