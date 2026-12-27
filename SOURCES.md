# Nekotave 音源插件规范 v1

音源是独立的 Cordis Host 插件。它回答两个问题：这是什么歌？现在去哪里播放？不要求安装 Web，不直接操作播放器、队列或数据库。类型以 [Source、Track](plugins/sources/index.ts) 为准；参考 [本地音源](plugins/source-local/index.ts)。

## 最小示例

放在 `plugins/source-demo/index.ts`，示例只支持一首已配置的本地歌曲。需通过 Loader 启用并提供有效的绝对路径 `file`。

```ts
import type { Context } from 'cordis'
import type { Source } from '../sources/index.ts'

export default {
  name: 'source-demo', inject: ['sources'],
  apply(ctx: Context, config: { file: string }) {
    const source: Source = {
      id: 'demo', name: '示例音乐',
      async resolve(input) {
        if (input !== '1') throw Error('未知曲目')
        return { sourceId: 'demo', trackId: '1', title: '示例',
          artist: null, album: null, duration: null }
      },
      async locate(id) {
        if (id !== '1') throw Error('未知曲目')
        return config.file
      },
    }
    ctx.effect(() => ctx.sources.register(source))
  },
}
```

## 契约

| 成员 | 约定 |
|---|---|
| `id` | 全局唯一、非空、稳定，建议小写短横线。多实例使用不同 ID。改名会使旧曲目失去来源。 |
| `name` | 非空展示名，不参与曲目身份判定。 |
| `resolve(input)` | 必选。解析来源自己的输入为 Track；可并发调用，不自动入队。 |
| `locate(trackId)` | 必选。每次播放时返回后端可读的绝对路径或有效媒体 URL；重启后仅凭曲目 ID 和配置也能解析。 |
| `cover(trackId)` | 可选。返回 `{data: Uint8Array, format: string}`，format 为图片 MIME，缺少封面返回 null。 |

音乐库以 `(sourceId, trackId)` 判重，不按歌名判重。`sourceId` 必须与注册 ID 一致。`trackId` 为非空稳定字符串，不使用临时签名地址。`title` 非空；`artist`、`album` 未知填 null；`duration` 单位秒，非负有限数字或 null。注册表只向导入方传递这六个字段。

## 生命周期与边界

- 插件用 `ctx.effect` 绑定注销函数。停用不删除曲库或队列；后续定位失败，重新注册相同 ID 后可重试。注销不保证取消正在执行的调用。
- 无法解析或播放时拒绝 Promise，不返回空地址，不自动切换来源。禁止在错误、元数据或日志中写入凭据。临时播放地址只交给后端引擎。
- 音源自行校验输入、路径和网络目标；不要将任意访客输入直接转交 libmpv。注册表仅做基本结构检查，不提供沙箱。不要向浏览器暴露原始 trackId（本地源包含路径）。
- v1 不强制搜索、歌词、下载、登录或歌单。当前曲库搜索不等于远程音源搜索；这些能力留待有实际提供者时扩展。

验证：在工程根目录运行 `npm run check` 和 `node --test tests/sources.test.ts`。新增音源还应测试真实资源解析、资源失效和重启后重新定位。
