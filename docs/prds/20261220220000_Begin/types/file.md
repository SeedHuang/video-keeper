# 类型定义 · 文件层

文件格式枚举、播放属性、文件基类，以及视频、音轨、音乐/有声书、字幕四类物料；物料不是 IP，只通过 IPInfo 绑定终端 IP。

```typescript
/**
 * 视频文件格式
 */
type videoType = "MP4" | "AVI" | "MOV" | "MKV" | "WebM" | "3GP" | "FLV" | "MPEG";

/**
 * 音频文件格式
 */
type audioType = "WAV" | "AIFF" | "FLAC" | "ALAC" | "MP3" | "AAC";

/**
 * 字幕与歌词文件格式
 *
 * `lrc` 为歌词，跟随音频 IP；其余为视频字幕，跟随视频 IP。
 */
type subTitlesType = "srt" | "sub" | "lrc" | "ssa" | "ass";

/**
 * 多媒体播放属性
 *
 * 视频文件与音频文件共用。
 */
interface Multimedia {
  /**
   * 播放时长
   *
   * 单位：秒
   */
  duration: number;
}

/**
 * 文件公共字段
 *
 * 视频文件、音频文件、字幕文件共用。
 */
interface FileBase {
  /** 文件 id（UUID） */
  id: string;
  /** 文件名称 */
  name: string;
  /** 文件内容 hash，用于同步时判断增量 */
  hash: string;
  /** 文件存储地址 */
  path: string;
  /** 入库时间 */
  createTime: Date;
  /** 最后修改时间 */
  lastModifiedTime: Date;
}

/**
 * 音频物料基类
 *
 * 文件层面只有格式，音轨与音乐/有声书在此层没有区别。
 */
interface Audio extends FileBase, Multimedia {
  /** 音频文件格式 */
  type: audioType;
}

/**
 * 音轨物料
 *
 * 服务于视频的配音轨或导演评论轨。语言与评论标记属于物理属性，
 * 播放时要按它们切换音轨。
 */
interface Track extends Audio {
  /** 绑定的视频侧 IP，一对一 */
  IPInfo: VideoIP;
  /** 音轨语种，如 zh-CN、ja-JP，用于播放时切换 */
  lang?: string;
  /** 是否为导演评论轨 */
  isDirector?: boolean;
}

/**
 * 音乐 / 有声书物料
 *
 * 具体是歌曲还是有声书，由绑定的 IP 决定。
 */
interface Sound extends Audio {
  /** 绑定的音频侧 IP，一对一 */
  IPInfo: SoundIP;
}

/**
 * 字幕物料
 *
 * 非 lrc 字幕跟随视频 IP，lrc 歌词跟随音频 IP。
 */
interface Subtitles extends FileBase {
  /** 字幕文件格式 */
  type: subTitlesType;
  /** 绑定的终端 IP，一对一：非 lrc 为 VideoIP，lrc 为 SoundIP */
  IPInfo: VideoIP | SoundIP;
  /** 字幕语种，如 zh-CN、ja-JP，用于播放时切换 */
  lang?: string;
}

/**
 * 视频文件
 */
interface Video extends FileBase, Multimedia {
  /** 视频文件格式 */
  type: videoType;
  /** 绑定的视频侧 IP，一对一 */
  IPInfo: VideoIP;
}
```
