# 我要做一个视频和音频播放器Android App以及它的Electron管理系统，

## 功能点
### 视频方面：
+ 支持市面上主流的视频格式，包括但不限于 mp4，mkv，ts等文件
+ 支持主流视频，音频编码；
+ 要支持杜比音效，支持hdr
+ 播放支持60帧播放，如果可以支持智能补帧的话，最好支持；
+ 双击播放/暂停，支持手势调节亮度、音量、进度条
+ 支持声轨切换
+ 支持在线搜索字幕和本地上传字幕，和字幕切换
+ 支持4k/60帧，1080p/60帧，720p/60帧
+ 最好支持插帧

### 音乐方面：
+ 支持市面上主流的是音频格式，wav，mp3，flac，等无损格式
+ 支持音频播放特效和显示音频封面的切换；
+ 支持在线搜索歌词和本地上传歌词加载；
+ 支持杜比音效增强；无损播放
+ 支持拖拽手势调整进度，支持拖拽查看歌词；

### 数据传输
+ windows指定文件夹，和android文件夹机器内容通过wifi进行单向，或双向文件的全量和增量同步（默认增量）；
+ 上述文件夹只限于video-keeper文件夹，以及下辖的video/<视频名>/video文件，audio文件，字幕文件，以及music/<音频名称>/音频文件，歌词文件，其他文件夹其下文件均不可以传输；

### 资源管理（Electron应用）
1. 所有视频和音乐存储在resource文件夹下，不设置默认resource文件夹，如果没有设置过resource文件夹，则打开应用就会跳出弹窗，让用户选择文件夹，或者新建文件夹作为resource文件夹
2. 支持windows本地和app端的双向全量/增量管理，只要同时处于统一wifi下，两者如果同时在线，就可以建立通信通道，方便双向传输，是否使用socket技术是一个选项
3. 



### 信息来源
视频，音频信息，以及标签分析的来源于对应的视频网站和音频网站的爬取，我希望可以建立自己的爬取能力，爬取的能力是不是有第三方解决方案可以使用，并且有通用的方式指定我要爬取什么？这样方便以后可以扩展爬取能力；





### 类型定义
```typescript
// 视频内容类型
type videoContentType = "movie" | "tvSeries" | "shortVideo";

// 音频类型
type soundContentType = "track" | "music" | "audiobook"

// 视频文件格式类型
type videoType = "MP4" | "AVI" | "MOV" | "MKV" | "WebM" | "3GP" | "FLV" | "MPEG";

// 音频文件格式类型
type audioType = "WAV" | "AIFF" | "FLAC" | "ALAC" | "MP3" | "AAC";

// 字幕文件格式类型
type subTitlesType = "srt" | "sub" | "lrc" | "ssa" | "ass";
```

```typescript
interface Multimedia {
  // 播放时间
  durations: number;
}
```

```typescript
interface Dimension {
  // 维度id
  id: string;
  // 中文名称
  zhName: string;
  // 外国名称
  foreignName: string;
}
```

```typescript
interface Tag {
  // 标签id
  id: string;
  // 中文名称
  zhName: string;
  // 外国名称
  foreignName: string;
  // 维度
  dimensions:Array<Dimension>
}
```



```typescript
interface FileBase {
  // id
  id: string;
  // 文件名称
  name: string;
  // 文件hash
  hash: string;
  // 文件存储i地址
  path: string;
  // 入库时间
  createTime: Date;
  // 修改时间
  lastModifiedTime: Date;
}
```

```typescript
interface IPBase {
  // id
  id:string;
  // 原著中文名称
  zhName: string;
  // 原著外文名称
  foreignName?: string;
  // 原著图
  poster?: string;
}
```

```typescript
interface OriginWork extends IPBase {
  // 作者们
  author: Array<Person>
}
```

```typescript
// 人物是啥？除了角色不是真人之外，其他的人物都是真人，他们既可以是导演，演员，作者，歌手，等；
interface Person extends IPBase {
  // 是否角色
  isACharacter: boolean;
}
```

```typescript
interface Movie extends IPBase {
  // 导演们
  directors?: Array<Person>;
  // 角色们
  character?: Array<Person>;
  // 演员们
  actors?: Array<Person>;
  // 原著
  originWork: OriginWork;
  //内容类型
  contentType: "movie";
}
```

```typescript
interface TVSeries extends IPBase {
  // 季
  season: number;
}
```

```typescript
interface Episode extends IPBase {
  // 季
  season: number;
  // 集
  num: number;
  // 导演们
  directors?: Array<Person>;
  // 角色们
  character?: Array<Person>;
  // 演员们
  actors?: Array<Person>;
  // 原著
  originWork: OriginWork;
  // 标签
  tags: Array<Tag>;
  //内容类型
  contentType: "tvSeries";
}
```

```typescript
interface ShortVideo extends IPBase {
  // 导演们
  directors?: Array<Person>;
  // 角色们
  character?: Array<Person>;
  // 演员们
  actors?: Array<Person>;
  // 原著
  originWorks?: Array<OriginWork>;
  //内容类型
  contentType: "shortVideo";
}
```

```typescript
interface Album extends IPBase {

}
```

```typescript
interface Music extends IPBase {
  // 专辑
  album? Album;
  // 声优/歌手
  voicers: Array<Person>;
  // IP相关信息
  tags: Array<Tag>;
  // 内容类型
  contentType: "music";
}
```

```typescript
interface Audiobook extends IPBase {
  // 专辑
  album? Album;
  // 声优/歌手
  voicers: Array<Person>;
  // IP相关信息
  tags: Array<Tag>;
  // 内容类型
  contentType: "audiobook";
}
```

```typescript
interface Track extends IPBase {
  // 内容类型
  contentType: "track";
}
```

```typescript
interface Audio extends FileBase, Multimedia {
  // 音频类型
  type: audioType;
  // IP信息 
  IPInfo：Array<IPBase>;
}
```

```typescript
interface Subtitles extends FileBase {
  // 字幕文件类型
  type: subTitlesType;
  // IP相关信息
  IPInfo: Array<IPBase>;
}
```

```typescript
interface Video extends FileBase, Multimedia {
  // 视频文件类型
  type: videoType;
  // IP相关信息
  IPInfo: Array<IPBase>;
}
```

### 