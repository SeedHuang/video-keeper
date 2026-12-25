# 类型定义 · IP 层

内容类型枚举、维度与标签、IP 基类、原著与人物、出演关系，以及电影、剧集、季、集、短视频、专辑、歌曲、有声书。

```typescript
/**
 * 视频内容类型
 *
 * 仅终端可播放 IP 使用，分组节点不带此字段。
 *
 * - `movie`：电影
 * - `episode`：剧集单集
 * - `shortVideo`：短视频
 */
type videoContentType = "movie" | "episode" | "shortVideo";

/**
 * 音频内容类型
 *
 * 仅终端可播放 IP 使用，分组节点不带此字段。
 *
 * - `music`：歌曲
 * - `audiobook`：有声书
 */
type soundContentType = "music" | "audiobook";

/**
 * 标签维度
 *
 * 标签的分类轴。
 */
interface Dimension {
  /** 维度 id（UUID） */
  id: string;
  /** 中文名称 */
  zhName: string;
  /** 外文名称 */
  foreignName: string;
}

/**
 * 标签
 *
 * 挂在可播放终端 IP 上，一个标签可归属多个维度。
 */
interface Tag {
  /** 标签 id（UUID） */
  id: string;
  /** 中文名称 */
  zhName: string;
  /** 外文名称 */
  foreignName: string;
  /** 所属维度 */
  dimensions: Array<Dimension>;
}

/**
 * IP 公共字段
 *
 * IP 是泛指：原作、剧集、季、集、电影、歌曲、有声书都可以是 IP。
 * `contentType` 只属于终端可播放 IP，分组节点、人员、原著都不带。
 */
interface IPBase {
  /** IP id（UUID） */
  id: string;
  /** 中文名称 */
  zhName: string;
  /** 外文名称 */
  foreignName?: string;
  /** 海报地址 */
  poster?: string;
  /** 年份（2026-12-25 修订：Q-3，IP 公共字段） */
  year?: number;
  /** 简介（2026-12-25 修订：Q-3，IP 公共字段） */
  overview?: string;
}

/**
 * 终端可播放 IP 基类
 *
 * 只有终端可播放 IP 继承此类，统一携带内容类型判别字段；
 * 分组节点、OriginWork、Person 直接继承 IPBase，不带 contentType。
 */
interface PlayableIPBase extends IPBase {
  /** 内容类型，由子接口以字面量收窄 */
  contentType: videoContentType | soundContentType;
}

/**
 * 视频侧终端 IP
 *
 * 可被视频物料、音轨物料、非 lrc 字幕绑定。
 */
interface VideoIP extends PlayableIPBase {
  /** 内容类型：电影 / 单集 / 短视频 */
  contentType: videoContentType;
  /** 导演列表 */
  directors?: Array<Person>;
  /** 出演关系 */
  cast?: Array<CastMember>;
  /** 标签 */
  tags: Array<Tag>;
  /** 原著，原创作品缺省；原著至多一个 */
  originWork?: OriginWork;
}

/**
 * 音频侧终端 IP
 *
 * 可被音频物料、lrc 歌词绑定。
 */
interface SoundIP extends PlayableIPBase {
  /** 内容类型：歌曲 / 有声书 */
  contentType: soundContentType;
  /** 所属专辑 */
  album?: Album;
  /** 声优/歌手 */
  voicers: Array<Person>;
  /** 出演关系：有声书用「角色 - 演播者」，音乐通常不填 */
  cast?: Array<CastMember>;
  /** 原著，原创作品缺省；原著至多一个（有声书是原著小说，音乐是原曲） */
  originWork?: OriginWork;
  /** 标签 */
  tags: Array<Tag>;
}

/**
 * 原著作品
 *
 * 可被电影、剧集单集、短视频引用。
 */
interface OriginWork extends IPBase {
  /** 作者列表 */
  author: Array<Person>;
}

/**
 * 人物
 *
 * 角色与真人共用此结构：虚构角色 `isACharacter` 为 true，
 * 真人（导演、演员、作者、歌手等）为 false。
 */
interface Person extends IPBase {
  /** 是否虚构角色 */
  isACharacter: boolean;
}

/**
 * 出演关系
 *
 * 一条记录表示「某演员饰演某角色」。
 * AI 作品只有角色、没有演员；本人出演（如综艺、纪录片）只有演员、没有角色。
 * 两个字段至少填一个。
 */
interface CastMember {
  /** 角色 */
  character?: Person;
  /** 演员 */
  actor?: Person;
  /** 出演定位：主演 / 配角 / 客串 / 龙套 / 本人 / 旁白（2026-12-25 修订：Q-4） */
  role?: "lead" | "supporting" | "guest" | "cameo" | "self" | "narrator";
  /** 番位，1 起（2026-12-25 修订：Q-4） */
  ord?: number;
}

/**
 * 电影，终端可播放 IP
 */
interface Movie extends VideoIP {
  /** 内容类型 */
  contentType: "movie";
}

/**
 * 剧集分组节点
 *
 * 只做归类：不挂文件、不带 contentType；季由 Season 承载。
 */
interface TVSeries extends IPBase {
  /** 导演列表 */
  directors?: Array<Person>;
  /** 出演关系 */
  cast?: Array<CastMember>;
  /** 原著，原创作品缺省；原著至多一个 */
  originWork?: OriginWork;
}

/**
 * 季分组节点
 *
 * 归属某部剧集，向下承载单集。
 */
interface Season extends IPBase {
  /** 第几季 */
  num: number;
  /** 所属剧集 */
  series?: TVSeries;
}

/**
 * 剧集单集，终端可播放 IP
 */
interface Episode extends VideoIP {
  /** 所属季（2026-12-25 修订：Q-2，无季剧集的虚拟第 1 季同样落为真实 Season(num=1) 节点） */
  season: Season;
  /** 第几集，季内唯一 */
  num: number;
  /** 播出日期 `YYYY-MM-DD`（2026-12-25 修订：Q-5） */
  airDate?: string;
  // 单集标题：`zhName` 为单集标题，缺失时展示「第 N 集」；剧照复用继承的 `poster`（2026-12-25 修订：Q-5）
  /** 内容类型 */
  contentType: "episode";
}

/**
 * 短视频，终端可播放 IP
 */
interface ShortVideo extends VideoIP {
  /** 内容类型 */
  contentType: "shortVideo";
}

/**
 * 专辑分组节点
 *
 * 只做归类：可分组歌曲与有声书，不挂文件、不带 contentType。
 */
interface Album extends IPBase {
  /** 歌手 / 播音 */
  voicers?: Array<Person>;
  /** 出演关系：有声书用「角色 - 演播者」 */
  cast?: Array<CastMember>;
  /** 原著，原创作品缺省；原著至多一个 */
  originWork?: OriginWork;
}

/**
 * 歌曲，终端可播放 IP
 */
interface Music extends SoundIP {
  /** 专辑内序号，1 起；老数据可能缺失 */
  num?: number;
  /** 内容类型 */
  contentType: "music";
}

/**
 * 有声书，终端可播放 IP
 */
interface Audiobook extends SoundIP {
  /** 章节序号，1 起；老数据可能缺失 */
  num?: number;
  /** 内容类型 */
  contentType: "audiobook";
}

```
