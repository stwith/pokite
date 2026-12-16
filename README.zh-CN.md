# Pokite · 口袋风筝

<img src="public/brand/pokite-mark.svg" width="88" height="88" alt="Pokite" />

[English](README.md) | 简体中文

[产品介绍网站](https://stwith.github.io/pokite/)

**电脑上的 Agent 继续跑，手机上接着聊同一个会话。**

Pokite 给电脑上的 Agent 会话加一个手机入口。离开电脑后，在同一个网页里
继续使用多个受支持的 Agent，查看进展、阅读结果、补充指令。无需手机 App，
通过局域网或 Tailscale 连接，自托管在你的电脑上。

Pokite 是一个自托管的移动端网页入口，让你从手机或平板继续使用电脑上
受支持的 Desktop Agent 会话。覆盖 **Codex Desktop、Hermes Desktop、
DeepSeek Harness、PenguinHarness 和 Claude Code CLI**，
各接入的能力与限制见下表。

你继续在原来的桌面客户端工作，手机打开网页，就能查看进展、阅读结果、补充指令。
项目、执行环境和模型凭据留在电脑上，通过家庭局域网或 Tailscale 连接。
Pokite 不运营外部中转服务器；模型推理
仍使用各 Agent 原先配置的服务。

> macOS 开发者预览版。Pokite 是安装在电脑上的本地服务，手机通过网页或 PWA 使用，不需要原生应用。当前提供源码安装；面向用户的本地服务安装包是后续交付目标。Windows/Linux 和多种 Desktop 版本尚未完成兼容验收。

## 六个核心特点

### 使用价值

- **离开电脑，继续原会话**：手机查看进展、阅读结果、补充指令，回到 Desktop 接着聊。同一会话共享的具体支持范围见下表。
- **多个 Agent，一个入口**：统一访问受支持的不同 Agent 和多个实例的项目与会话。
- **保留原来的工作方式**：继续使用熟悉的 Desktop 客户端、项目和执行环境。

### 连接方式

- **无需手机 App**：手机、平板打开浏览器即可，不需要注册 Pokite 账号。
- **局域网 / Tailscale**：在家通过局域网访问，外出通过自己的 Tailscale 网络连接。
- **自托管在你的电脑上**：Pokite 服务由你运行，不依赖 Pokite 托管的中转服务器。

模型调用仍使用各 Agent 配置的服务；
Tailscale 在无法直连时可能使用加密中继。自托管不等于所有接入都能离线运行。

## 离开电脑，也能接着聊

在 Desktop 开始任务，电脑保持运行。拿起手机查看结果，再给同一个受支持的
会话补充一条指令。回到电脑后，从原会话继续。整个流程只有：选择已有项目 →
打开会话 → 阅读或回复。

<img src="assets/readme/mobile-session.png" width="340" alt="Pokite 手机网页演示：查看结账页面修改结果，并在同一个会话中从手机补充修改指令" />

*真实 Pokite 界面，使用虚构的演示项目和对话。图片不含个人会话、凭据或访问二维码；
用于说明交互流程，不代表真实任务执行或性能测试。*

## 手机如何共享 Desktop 会话

```mermaid
flowchart LR
    Phone["手机 / 平板浏览器"] -->|"局域网或 Tailscale · 访问码"| Pocket["电脑上的 Pokite"]
    Desktop["原来的 Desktop 客户端"] <--> Backend["同一个 Agent 后端与会话"]
    Pocket <-->|"本地适配器"| Backend
    Backend --> Project["电脑上已有的项目文件"]
```

上图对应 **Codex Desktop、Hermes Desktop** 的共享方式：Codex 使用本地转发进程，
Hermes 使用其 gateway 的本地客户端接口。DSH 和 Penguin 复用已有服务；Claude CLI 通过 SDK 恢复执行；
不同接入不能一概称为相同的 Desktop 共享方式。

## Pokite 的取舍

| 你需要什么 | Pokite 怎么做 |
| --- | --- |
| 继续电脑里已经开始的会话 | 优先接入原 Desktop 后端，不要求迁移到新的工作区 |
| 手机上方便地阅读和回复 | 使用适合小屏幕的对话界面，不是桌面投屏 |
| 保留电脑上已经配置好的环境 | 任务仍在电脑执行，各 Agent 的接入能力单独说明 |
| 一个轻便的移动入口 | 不需要 Pokite 手机 App，也不需要注册 Pokite 账号 |
| 在家或外出都能访问 | 使用局域网或自己的 Tailscale 网络，保留访问码认证 |

我们聚焦 **项目 → 会话 → 查看进展与回复**，不做完整终端、云端开发工作区或
另一套 Agent 运行时。部分接入需要安装插件、启用共享或重启 Desktop；目前不承诺
所有本机 AI 应用都能即装即用。

## 支持的 Agent

| 接入 | 查看 | 发送与执行方式 | 边界 |
| --- | --- | --- | --- |
| Codex Desktop，多实例 | 项目、会话、对话 | 共享 Desktop 原有后端，支持排队 | 实验性；需启用共享并重启对应 Desktop，版本敏感 |
| Hermes Desktop | 按配置与目录分组的 Desktop 会话 | 通过 Hermes gateway 恢复历史会话并提交，支持排队 | 实验性；Desktop 保持连接；审批和模型切换在 Desktop 完成 |
| DeepSeek Harness | 已有项目与会话 | 复用原生 Web API | 原服务需运行 |
| PenguinHarness | 已有项目与会话 | 复用本地服务 | 已有会话不支持切换模型 |
| Claude Code CLI | 本地 CLI 会话 | Agent SDK 恢复执行 | 不共享 Desktop；不要与外部 CLI 同时写同一会话 |
| Claude Desktop Cowork（含 Chat） | 云端项目及统一会话 | 新建、继续云端会话，切换模型与推理强度 | 实验性；首次可能需要 Mac 授权；统一 CSE 会话 |
| Claude Desktop Code | 已建立 Remote Control 的本地会话 | 经原桥接回复，按 Code 模型目录选择模型和强度 | Desktop 需运行并开启 Remote Control；新建会话仍需在 Desktop 完成 |

独立 **Claude Code CLI** 会排除 Desktop 所属会话，不用于接管 Desktop Code。
Desktop 接入从当前账号的云端目录发现项目和统一 Chat/Cowork 会话，不再依赖本地关联索引。Desktop Code 按原本地目录单独分组，仅接入已建立的原生桥接。发现已安装的 Agent 不代表它已经连接或支持发送。

## 开始使用

**电脑安装服务，手机打开网页。** 安装包负责部署运行环境、本地服务及必要的接入脚本；
配置和使用界面放在浏览器中，无需安装 Pokite 原生桌面或手机应用。
安装包尚未发布，目前请按下方步骤从源码安装。详见 [安装与发布定位](docs/macos-distribution.md)。
网页界面支持中文和 English，可在语言选择框中切换。

要求：macOS、Node.js 22.23.0 或更高版本（支持 `node:sqlite`），以及已安装、登录的 Agent。推荐先确认它在原客户端能正常工作。

```sh
git clone https://github.com/stwith/pokite.git
cd pokite
npm ci
npm run build
npm run discover
npm run setup -- --dry-run
npm run setup
npm start
```

1. 在电脑打开 `http://127.0.0.1:3230`。
2. 在电脑上运行 `npm run open`，用长期访问码打开网页。局域网、Tailscale HTTP 和 HTTPS 共用同一个码，可以在自己的多台设备上重复使用。
3. 在侧栏选择 Agent 和项目。底部二维码按钮提供局域网和 Tailscale 两种连接地址。
4. 手机连接对应网络后扫码，或在 Pokite 首屏选择二维码图片。识别在浏览器本地进行，不上传照片。

Codex 初次发现默认只读。明确启用共享：

```sh
npm run setup -- --enable-codex
```

等待 Desktop 任务完成后，退出并重新打开对应 Desktop。安装脚本不自动重启它，也不改变模型和账号配置。实例配置保存在 `~/Library/Application Support/Pokite/state/instances.json`，可使用 `npm run doctor` 检查环境。

## Hermes Desktop 接入

适用于 Hermes 0.23 及以上，无需安装插件。Pokite 和 Hermes 自带的 CLI、TUI、
桌面版一样，通过本用户专属的 `~/.hermes/gateway.sock` 申请一次性凭证，再访问
本机的 Hermes gateway。gateway 服务的所有 profile 都会出现在 Pokite 中。

已有 `~/Library/Application Support/Pokite/state/instances.json` 的安装需增加
`provider: "hermesDesktop"`、名称和 Hermes 根目录（通常 `~/.hermes`）。不要覆盖
其他实例配置。

消息进入 Hermes 自己的会话队列，会话忙时自动排队；重试不会重复提交。Pokite 断开
连接不会结束会话，也不会中断正在运行的任务。审批和模型切换仍在 Desktop 完成。
旧版 Pokite 安装过 `plugins/pokite` 插件，现在已不需要，可运行
`hermes plugins disable pokite`（命名配置加 `--profile main`）停用。详见
[Hermes 接入说明](integrations/hermes-desktop/README.md)。

## 网络与认证

新安装默认只监听本机回环和当前可用的 Tailscale IPv4 地址。推荐使用私有
Tailscale Serve HTTPS：`tailscale serve --bg http://127.0.0.1:3230`。
需要可信局域网 HTTP 时，显式使用 `POKITE_ALLOW_LAN=true npm start`，或在状态
目录的 `network.json` 写入 `{"allowLan":true}`。公共网络应使用 HTTPS。

Pokite 面向个人自用：**所有网络和设备共用一个 20 位字母数字长期访问码**，没有一次性配对码，
也不为每台设备换发凭据。二维码和连接链接都携带同一个码。不同网址的浏览器存储
仍然独立，但输入的码完全相同，不需要分别申请。

这是已确定的个人自用设计：不自动过期、不限制使用次数，保留状态目录时重启和升级
也不换码。设计依据、重置流程与维护约束见[访问设计说明](docs/plans/2026-09-26-shared-access.md)。

需要作废旧链接时，在电脑本机 `http://127.0.0.1:3230` 打开“设置 → 重置访问码”，
二次确认后立即生效。其他页面改用新码，并重新开启通知。Agent 账号、会话和已接受
的任务不受影响。手机可在设置中查看 Agent 连接状态，并切换已保存接入的侧栏显示；新增 Agent 接入需在电脑上完成。安装共享组件、修改 Desktop 启动配置和重置访问码仍仅允许已认证的 localhost 直连请求。

访问安全依赖访问码的 100 bit 随机熵与保密性。错误尝试后的 429 是反馈提示，不是阻止暴力猜测的安全边界；有效访问码不受错误尝试计数影响，避免旧页面阻断本机恢复。

命令行也可重置：先 `npm run stop`，再 `npm run rotate-token`，然后启动服务
（`npm start` 或 `node scripts/start.mjs`），运行 `npm run open`。服务正在运行时，
命令行重置会拒绝执行。此次从临时的逐设备方案切回，不再更换已有长期码；此前保存
了独立设备凭据的页面，输入长期码或重新扫连接二维码即可。

Tailscale 检测同时支持 PATH 命令和 macOS App 内的可执行文件，每十秒刷新监听，
只展示已确认、且服务实际监听的 Tailscale 地址。

Claude Desktop Chat/Cowork 使用本机请求代理，钥匙串密钥、登录 Cookie 和 OAuth 令牌不离开原生进程。
运行 `npm run setup:cowork` 后，在 Agent 接入中启用。详见 [Cowork 接入与边界](docs/cowork.md)。
独立 Claude Code CLI 仍是单独入口，Desktop Code 通过已建立的 Remote Control 接入；统一 Chat/Cowork 使用云端目录接入。

- 局域网：`http://<电脑局域网IP>:3230`。
- Tailscale：两台设备连入同一 tailnet 后，使用电脑的 Tailscale 地址。
- 保留访问码认证；二维码和连接链接含凭据，不能公开分享。
- 普通 HTTP 没有 TLS 加密。仅在可信网络使用；远程访问优先使用受限的 Tailscale 网络。不要把端口暴露到公网。
- Tailscale 自身可能使用 DERP 中继。Pokite 不运营中转服务器；Agent 模型调用仍依赖原厂或已配置的外部服务。

## 添加到主屏幕

手机完成连接后，可在 Safari 分享菜单选择“添加到主屏幕”，如有“作为 Web App 打开”，保持开启。其他浏览器按其菜单操作。

HTTP 地址的独立窗口/安装行为取决于系统。独立窗口可能不继承浏览器认证，可用二维码图片重新配对。HTTP 不支持网页内实时摄像头扫码或后台推送。Service Worker 仅处理通知，不缓存私有对话，也不离线执行或后台重发指令。

## 任务完成通知

通过 HTTPS 打开 Pokite；iPhone/iPad 需要先添加到主屏幕并从那里启动。
在侧栏设置中直接打开“任务通知”开关。所有已接入 Agent 的项目均纳入监听，
不需要逐项目关注。任务完成、失败时会尝试推送，点击可进入对应会话。
新项目自动发现，历史完成记录不补发。

通知显示 Agent、任务状态、会话标题和项目路径，不包含对话正文。Mac 与 Pokite 需保持运行并连接互联网；
通知通过浏览器厂商的推送服务发送，无需 Pokite 云中转或公网入站端口。
点击后访问电脑仍需局域网或 Tailscale 连通。可单独关闭本设备通知；
系统专注模式、网络和推送服务可能影响送达。推送服务接收
不等于手机已显示。当前通过轮询检测状态，未观察到明确完成证据的任务不会
猜测为成功；断网期间短暂发生且未保留的原生状态可能无法恢复。

侧栏“设置 → 退出连接”仅清除当前浏览器访问码，不停止电脑上的任务，也不影响其他页面保存的访问码。电脑必须保持开机且 Pokite 服务运行。

## 运行与开发

```sh
node scripts/start.mjs  # 后台启动网页服务
node scripts/service.mjs install  # 注册为 launchd 服务：登录时自启，退出后自动拉起
                                  # （uninstall | restart | status；之后 start/stop 都经由 launchd）
node scripts/stop.mjs   # 等待提交持久化后停止服务
npm test
npm run build
npm run dev            # 前端开发服务，后端需单独启动
```

停止网页服务可能中断它拥有的 Claude Code SDK 执行。它不会退出原生 Desktop。默认没有网页服务的开机自启。

高级配置使用 `POKITE_CONFIG`、`POKITE_STATE_DIR`、`POKITE_SHARED_CONFIG`；旧 `POCKET_*` 名称继续兼容已安装的启动器。

## 已知限制

- Codex Desktop 原生撤回再编辑可能出现 `App-server queued follow-up no longer exists`；首版不宣称已修复厂商客户端问题。
- 某些原生错误不会持久化；网页可以显示收到的错误和重试事件，但不保证恢复所有历史瞬时事件。
- 浏览器关闭或离线不代表任务已取消。结果不明的提交不会盲目重发。
- 当前仍是开发者预览版，安装诊断和跨设备体验还在迭代。

## 状态、迁移和卸载

macOS 状态目录为 `~/Library/Application Support/Pokite/state`。旧安装先使用
原状态路径停止服务，再运行 `npm run migrate-state -- --apply`。未使用的验证
目录移入废纸篓，`.local` 仅保留兼容现有 Desktop 进程的符号链接，不重复存储。
废纸篓仍在同一磁盘，需清空后才释放空间，不等于外部备份。

Codex setup 会在状态目录安装独立 Node runtime 和固定启动器。仓库、依赖或
runtime 缺失时，启动器回退到原始 Desktop 二进制。卸载请运行
`npm run uninstall -- --apply`，停止 Pokite 后再删除仓库；账号、会话和本地
状态均保留，旧客户端仍可通过保留的启动器回退。

已完成操作的详细结果、队列消息正文最多保留七天，并有数量和体积上限。
小型哈希回执保存在 SQLite，阻止旧请求 ID 再次执行。待确认或未发送消息不
自动删除；确认原会话结果后，移除待确认记录即可继续队列。

## 贡献与许可

欢迎提交 Issue，附上系统、Node 和 Agent 版本及复现步骤。请删除访问码、二维码、账号、真实会话和日志中的凭据。

MIT License，见 [LICENSE](LICENSE)。第三方依赖沿用各自许可证。
