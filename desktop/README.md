# Nekotave Desktop · M5 原型

独立桌面外壳，复用现有 Cordis、Node Host、WebUI 和 libmpv，不向无界面服务引入 Electron。默认仅绑定 127.0.0.1 的系统分配端口；关闭在线点歌，不接入已部署的播放器。桌面与 Web 服务的 SQLite、下载、缓存、状态目录相互独立。

## 开发运行

准备 Node.js 26、npm 与当前平台的 libmpv 动态库（可指定 `LIBMPV_PATH`）。在主工程目录执行：

```sh
npm ci
cd desktop
npm ci
npm start
```

“文件 → 添加音乐到队列…”（Ctrl+O / ⌘O）可多选本地音乐。空闲时自动播放第一首，已有播放或暂停时仅追加。无法识别的文件跳过并提示数量。

`npm run smoke` 使用独立临时配置目录和 libmpv 空音频输出，验证真实窗口、WebUI 自动登录、通过 IPC 导入合成 WAV、播放进度和退出，不需要扬声器。Linux 无显示器时可用 `xvfb-run -a npm run smoke`。正常启动应使用非特权账户，保留 Chromium 沙箱。

已在 Debian 容器 + Xvfb、Electron 45.8.2、独立 Node 26 通过上述测试。容器以 root 运行，测试时额外传入 `--no-sandbox`；这不验证正常桌面的沙箱、文件选择器交互或声卡。Windows 和 macOS 尚未实测。

- 使用独立 Node 子进程，不通过命令行、URL 或日志传递控制码。不能用 Electron RunAsNode 替代：Linux 实测内置 FFmpeg 与系统 libmpv 的 libavutil 版本冲突。主窗口使用临时会话，仅向本机播放器顶层页面注入控制码。第三方 Web 插件与主界面同源，仍须信任其代码。
- 数据在 Electron 的 `userData/host`，随用户持久化；桌面端不读取外部 `MUSIC_CONFIG`。关闭最后一个窗口即请求 Host 正常关闭，等待队列落盘和插件释放，8 秒未退出则强制结束。再次启动仅聚焦已有窗口。

## 第三方音源

桌面菜单「音源 → 管理第三方音源」输入 `https://github.com/owner/repo`。仅支持公开仓库最新正式 Release 的 `nekotave-source.json` 附件，需有 GitHub 提供的 SHA-256 摘要，最大 4 MiB。不会克隆仓库、执行安装脚本或自动更新。重新输入同一仓库可手动更新，移除或安装后重启生效。插件保存在用户数据的 `host/sources`，移除不删除账号和曲库。若插件导致启动失败，完全退出后用 `--no-sources` 启动，再从菜单移除。

插件运行于 Node Host，**没有权限沙箱**。摘要不证明作者可信。只安装已审查的插件。格式为 `{"format":1,"id":"demo","version":"1.0.0","files":{"dist/index.js":"…"}}`，文件值为 UTF-8 源码字符串，额外支持 `client/manifest.json` 和 `client/*.js`（小写字母、数字、连字符和下划线）。入口默认导出 Cordis 插件，注册与 id 一致的音源；除 Node 内置模块外依赖应预先打入入口。

## 分发方案（尚未产出安装包）

在 desktop 目录执行 `npm run stage -- /path/to/new-resources`（目标不存在，上级目录存在），按文件白名单生成 Electron 的 app、host 和独立 runtime 资源。只内置本地音源，不复制仓库外的音源、用户数据或开发依赖。此命令不是安装器，仍需配套当前平台的 Electron、libmpv 及系统依赖。不同系统、CPU 和 Linux libc 不可混用产物。`npm test` 运行离线音源安装测试。

在每个目标系统和架构分别进行干净构建。应用目录仅放桌面入口、预加载脚本与包声明；将主工程运行必需的 TypeScript、默认配置、插件、生产依赖及 `desktop/host.mjs` 复制到 `resources/host/`（不放入 ASAR）。将独立 Node 26 运行时放到 `resources/runtime/node`（Windows 为 `node.exe`）。不要打包数据库、登录凭据、测试配置和开发目录。检查 Koffi 平台二进制与 libmpv 依赖、许可证及再分发要求。

- Windows：验证 `mpv-2.dll` 和依赖 DLL 的搜索路径，构建签名安装程序。
- macOS：分别验证 arm64/x64，处理 `libmpv.2.dylib` 依赖与 rpath，对嵌套二进制签名并公证。
- Linux：验证 `libmpv.so.2`、桌面音频服务与 Chromium 沙箱，优先系统包依赖。

发行前逐平台检查实际音频输出、窗口缩放、退出和数据升级。此原型不包含自动更新、托盘和安装器。
