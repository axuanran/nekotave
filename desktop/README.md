# Nekotave Desktop · M5.2 预览版

独立桌面外壳，复用现有 Cordis、Node Host、WebUI 和 libmpv，不向无界面服务引入 Electron。默认仅绑定 127.0.0.1 的系统分配端口；关闭在线点歌，不接入已部署的播放器。桌面与 Web 服务的 SQLite、下载、缓存、状态目录相互独立。

## 安装预览版

内置独立 Node 26 和本地音源，不含第三方音源。Windows 可在首次启动时下载 libmpv，其他平台使用系统 libmpv。不必安装开发工具或 npm。请核对发行页的 SHA256SUMS；当前没有受信任的发行签名或 macOS 公证。

- Debian 12 / Ubuntu 24.04 x64：优先 `sudo apt install ./Nekotave-*-linux-amd64.deb`，自动解析 libmpv2。AppImage 需要系统 libmpv2 和 FUSE 2，先 `chmod +x Nekotave-*.AppImage`，再以普通用户运行。
- macOS：按 CPU 选 arm64 或 x64 DMG，安装同架构 `brew install mpv`，将应用拖入 Applications。自动查找 Homebrew 默认目录，也可指定 `LIBMPV_PATH`。仅本地临时签名，Gatekeeper 可能阻止启动。
- Windows x64：安装版和 portable 版首次运行选择「下载并启动」。从 GitHub 获取 [shinchiro x64 libmpv](https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210) 及 [7zr](https://github.com/ip7z/7zip/releases/tag/26.06)，按固定 SHA-256 校验工具、压缩包和 DLL，解压后清理临时文件。下次启动无需联网。离线可选可信的 x64 `libmpv-2.dll`（不是 mpv.exe）。两种版本共用用户数据目录；要重选可在退出后移除 `userData/host/libmpv/custom-path.txt`。环境变量 `LIBMPV_PATH` 优先于以上设置。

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

## 本机构建与 GitHub Actions

在 desktop 目录用目标架构的 Node 26 执行 `npm ci`、`npm test`、`npm run dist`。Linux 构建还需 binutils、fakeroot、xz-utils。输出在 `dist/`。不支持跨平台混用二进制。构建验证内置 Node 能加载 Koffi 并找到 Cordis；可用发行版可执行程序加 `--smoke` 验证临时配置下的播放和退出。

主分支修改桌面端或手动运行 Nekotave Desktop 时只上传 Actions 构建附件。发布时同步更新桌面版本和锁文件，推送对应 `desktop-vX.Y.Z` 标签；四个任务成功、六个附件齐备后才创建带 SHA-256 清单的 GitHub 预发行版。Linux CI 解包两种格式运行虚拟显示测试；Windows 和 macOS 仍需真机验证。

在 desktop 目录执行 `npm run stage -- /path/to/new-resources`（目标不存在，上级目录存在），按文件白名单生成 Electron 的 app、host 和独立 runtime 资源。只内置本地音源，不复制仓库外的音源、用户数据或开发依赖。此命令不是安装器，仍需配套当前平台的 Electron、libmpv 及系统依赖。不同系统、CPU 和 Linux libc 不可混用产物。`npm test` 运行离线音源安装测试。

正式发行前逐平台检查实际音频输出、窗口缩放、沙箱、退出和数据升级，以及签名、许可证和再分发要求。暂不含自动更新、托盘。
