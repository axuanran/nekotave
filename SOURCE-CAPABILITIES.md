# Nekotave · 音源能力协议 V1.1（设计草案）

基于 [V1](./SOURCES.md) 与 [注册中心](./plugins/sources/index.ts)。本稿不改变现有运行时。借鉴 [YesPlayMusic 的搜索分类](../player/docs/plugins.zh-CN.md#L167)，但不假定每个音源都能搜索。

## 1. 约定

- 继续要求 `id / name / resolve / locate`。保留 `cover` 的原签名和 `list()` 的原返回值。新增 `describe(id)` 获取能力快照；不向插件要求第二份布尔声明。
- 注册时校验可选函数并推断能力。缺失即不支持，提供非函数则拒绝注册。能力在一次注册期间固定；替换实现需重新注册。只识别协议白名单，绝不将任意方法透传成 RPC。
- 只有 `search` 支持的分类不能从函数本身可靠推断，因此允许 `searchKinds`。省略默认 `['tracks']`；空数组、重复、未知值、无 search 却声明分类均拒绝。第一批只实现 tracks，其他分类等有对应结果类型与详情接口再开放。

## 2. 第一批接口（TypeScript 示意）

```ts
type Request = { signal: AbortSignal }
type Page<T> = { items: T[]; next: string | null }
type Lyrics = { format: 'lrc' | 'text'; original: string; translation?: string }
interface SourceV11 extends Source {
  searchKinds?: readonly 'tracks'[]
  search?(q: Request & { query: string; kind: 'tracks'; limit: number; cursor?: string }): Promise<Page<Track>>
  lyrics?(q: Request & { trackId: string }): Promise<Lyrics | null>
}
```

`describe` 返回可序列化的公开描述。例如现有本地音源：

```json
{"id":"local","name":"本地音乐","capabilities":{"cover":true,"searchKinds":[],"lyrics":false}}
```

`[]` 表示无远程查询接口，不影响音乐库自己的数据库搜索。`cover` 或 `lyrics` 返回 null 是单曲没有内容，不撤销整个音源的能力。歌词按纯文本展示，不解析 HTML。

## 3. 查询与播放

1. Web 默认查已导入音乐库。用户明确选择可搜索音源后，才将关键词交给该源。首版不做跨源合并，避免把关键词发给其他服务。
2. Host 校验权限与分类；关键词去首尾空白后 1–128 字符，limit 默认 20、范围 1–50。游标仅在同音源、同查询、同分类与同账号内有效。切换查询取消旧请求，忽略迟到结果。默认超时 10 秒。
3. 注册中心校验页长、游标、Track 字段和 sourceId，沿用 resolve 的元数据规则。返回搜索结果不入库、不入队、不调用 locate。Web 仅拿公开元数据与短期结果引用，不暴露本地路径、凭据、真实播放 URL 或原始游标。
4. 用户点“加入队列”后，Host 重新检查权限，通过绑定当前会话和注册实例的结果引用取回 Track，交给队列服务。引用过期提示重新搜索；禁止浏览器传任意路径给 resolve。收藏是独立动作。轮到播放才调用 locate。
5. 现有 V1 的 resolve(input) 是导入接口，不假定它支持 trackId 反查。已有队列继续使用持久化 Track；插件卸载不清空队列。

## 4. 生命周期与界面

注册或卸载时发布 `sources/changed`，Web 插件刷新快照；重连拉取完整快照。卸载取消该实例请求并使引用失效，同 ID 重载也不接受旧结果。已交给引擎的音频不主动停止。当前曲目切换后，旧歌词不得覆盖新曲目。

| 状态 | Web 行为 | Host 行为 |
|---|---|---|
| 不支持 | 隐藏相应入口 | UNSUPPORTED |
| 无用户权限 | 隐藏或禁用操作 | FORBIDDEN |
| 音源需要登录 | 显示连接账号提示 | LOGIN_REQUIRED |
| 暂时超时 | 保留入口，提供重试 | TIMEOUT |
| 源已卸载 | 搜索退回音乐库，队列保留来源标记 | SOURCE_UNAVAILABLE |
| 返回结构不合法 | 显示来源异常 | INVALID_RESULT |

音源能力只回答“实现了什么”，不代表当前账号有权使用。现有控制码不等于第三方音乐账号。错误对外只给安全文案，不返回上游响应体。

## 5. 后续扩展边界

- 歌单拆分为列表、详情、写入；排行榜可复用只读歌单详情。拥有读取能力不推导写权限。
- 登录由音源提供账号连接流程，与 Nekotave 自身用户认证分离。登录状态按账号查询，不写入静态描述。
- 下载需音源明确提供可下载资源；不得由 locate 推断允许下载。任务、限速、缓存由独立插件管理。
- 音质枚举、专辑与歌手详情等有真实音源需求后再约定。标准入口由通用 Web 插件渲染，音源无需 Vue 依赖。

## 6. 验收顺序

1. 旧本地插件零改动启动，list 与旧测试不变；非法分类和可选方法被拒绝。
2. 用模拟源验证搜索翻页、空歌词、错误元数据、超时和卸载重载；搜索不能改变库、队列或播放状态。
3. 双页面验证入口动态更新、旧响应丢弃、越权请求拒绝、入队后同步、播放时才解析地址。
