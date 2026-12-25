# Minimal Desktop

一款运行在浏览器里的 iOS 风格桌面，支持应用管理、文件夹、组件、隐私桌面与多端同步。同时提供 Chrome / Firefox 浏览器扩展（新标签页）。

<p align="center">
  <img src="docs/preview.webp" alt="Minimal Desktop 桌面预览" width="720" />
</p>

> **在线体验**：
> - Cloudflare Pages：<https://mdsk.pages.dev/>
> - GitHub Pages：<https://qq5855144.github.io/Minimal-Desktop/>

## 扩展安装

- **狐猴浏览器** · [在狐猴扩展商店安装 Minimal Desktop](https://store.lemur.osmangroupx.com/ext?id=eebbmnggihhbaeejkhdinnbilelbmaef)

安装后打开一个新标签页，即可进入 Minimal Desktop。

### 从 GitHub Release 安装

在 [最新 Release](https://github.com/qq5855144/Minimal-Desktop/releases/latest) 的 **Assets** 中选择对应产物。

| 浏览器 | 产物 | 安装方法 |
| --- | --- | --- |
| Chrome / Chromium | `minimal-desktop-extension-*.zip` | 解压后打开扩展管理页（Chrome 为 `chrome://extensions/`），开启「开发者模式」，点击「加载已解压的扩展程序」，选择含 `manifest.json` 的目录。 |
| 支持本地 CRX 安装的 Chromium 浏览器 | `minimal-desktop-extension-*.crx` | 在浏览器的扩展管理页导入下载的 CRX 文件并确认安装。浏览器限制 CRX 侧载时，可使用上面的 ZIP 方式。 |
| Firefox（持久安装，推荐） | `minimal-desktop-firefox-*.xpi` | 下载后在 `about:addons` 右上角齿轮选择「从文件安装附加组件」，选中该 XPI。由 AMO 的 unlisted 渠道签名，重启 Firefox 后附加组件与已授予的位置权限都会保留。 |
| Firefox（临时测试） | `minimal-desktop-extension-*.zip` | 解压后打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择解压目录内的 `manifest.json`。重启 Firefox 后需重新加载，位置等站点权限也会重新询问；长期使用请改用上面的签名 XPI。 |

## 基础操作

### 添加应用

点击桌面上的「添加应用」图标，输入应用名称和网址即可创建新图标。支持自动抓取网站 favicon 作为图标。

### 打开应用

单击任意应用图标，在新标签页中打开对应网址。

### 移动图标

按住图标约 0.5 秒完成长按识别：普通应用与文件夹会同时显示操作菜单；继续移动手指即切换为拖拽并自动关闭菜单，拖至目标位置后松手。长按前的滑动不会误启动拖拽，拖到页面边缘会自动切换到相邻页。

### 切换页面

左右滑动桌面，或点击底部的分页指示点跳转到指定页。拖拽项目到最末页边缘会按需创建页面；页面清空后会自动回收。

### 长按菜单

长按后保持不动即可访问应用的「编辑」「删除」，或文件夹的「重命名」「解散」。按 `Esc` 或点击菜单外部可关闭。

## 文件夹

- 将图标拖到另一个图标上方并悬停约 0.8 秒，两者自动合并为文件夹
- 单击文件夹图标展开内容；点击外部区域或按 Esc 关闭
- 打开文件夹后点击标题即可重命名
- 长按内部图标后继续移动可在文件夹内排序，拖出到桌面区域即可移出
- 单个文件夹最多容纳 9 个应用

## 隐私桌面

点击底部分页指示区左侧的锁形按钮进入。首次使用需设置 6 位 PIN 码，可在「设置 → 隐私桌面」中修改。

- PIN 经 AES-256-GCM 加密存储，无法找回，请牢记
- 隐私桌面支持文件夹与多页；靠近普通桌面的第一页为 `-1`，继续向左依次为 `-2`、`-3`……
- 长按图标或文件夹后继续拖到左边缘进入已解锁的隐私页，放入空位即可移入；从隐私页拖到右边缘可移回普通桌面
- 在最左隐私页继续边缘拖拽会按需创建新的负页，空隐私页会自动回收并紧凑重编号
- 连续输入错误 PIN 5 次后锁定 60 秒
- 新建 vault 使用 PBKDF2-SHA-256（600,000 次迭代）派生密钥；旧版 100,000 次迭代的 vault 仍可解锁

> 6 位 PIN 适合防止日常误触，不能替代高熵密码。拿到加密备份的攻击者仍可离线尝试 PIN，请保持同步仓库私有并保护好设备。

## 桌面组件

默认桌面包含时钟与搜索两个组件，均可在「设置 → 组件管理」中启用/隐藏，并可拖动到有足够空间的位置。搜索引擎支持内置引擎（百度 / Bing / Google 等）或自定义 `{q}` 占位符模板；在引擎池中长按任意引擎可编辑或删除，包括内置引擎。

## 设置

点击桌面上的「设置」图标打开设置面板。

- 外观：磨砂玻璃（默认）与新拟态两种风格
- 壁纸：支持本地图片 / GIF，通过 IndexedDB 持久化；可选叠加色彩滤镜
- 图标：大小 36–64px、窄屏每行可选 4–10 列、电脑端默认至少 6 列并可扩展至 10 列、每页 1–16 行
- 撤销/重做：`Ctrl/Cmd+Z` 与 `Ctrl/Cmd+Shift+Z`（或 `Ctrl+Y`），最多 50 步
- 页面：由边缘拖拽按需创建，空页自动回收

## 多端同步

通过 GitHub 私有仓库同步桌面数据（含加密隐私 vault、外观设置和壁纸）。本地图片或视频壁纸会作为独立媒体文件保存，并在下载时执行 SHA-256 完整性校验；桌面数据变化时可复用未变化的壁纸文件，避免重复上传。

1. 点击「同步」图标打开同步设置
2. 推荐使用 Fine-grained Personal Access Token，仅授予备份仓库 Contents 读写权限
3. Token 默认只保存在当前浏览会话（`sessionStorage`）；勾选「保持登录」后可持久化，下次打开自动连接
4. 「同步到云端」保存到云端。恢复前会显示差异摘要，确认后才覆盖本地。

自动同步会在连续修改停止 5 秒后保存最新的已落盘快照。上传时核对云端备份指纹。其他设备先更新备份时，本机修改继续保留，可以先查看差异，或手动确认使用本机版本。当前云端版本会留在 Git 历史中。分支上其他文件发生变化、或遇到临时网络故障时，队列继续重试。相同快照不会重复创建提交。

默认外观内置一张 1920×1200 的“午夜极光”本地 WebP 壁纸；深色低对比中心保证图标可读，外围青蓝、紫色与珊瑚柔光用于增强毛玻璃的景深和折射层次。旧版默认 SVG 设置会自动迁移，不需要重新选择壁纸。

## 云盘

- 在云同步登录后打开桌面「云盘」，首次进入会创建独立私有仓库 `minimal-desktop-drive`。令牌需要对云盘仓库有权限，首次创建仓库还需相应的仓库创建权限。
- 云盘独立页面支持多选上传到当前目录、下载、目录创建、重命名、移动和删除。超过单块大小的文件会分块加密传输，仍受 GitHub 仓库容量、API 和浏览器可用存储空间限制。密钥放在私有仓库的 `minimal-desktop-drive-key-v1` 标签中，删除的文件仍保留在 Git 历史里。
- 「分享文件」可打开设备的系统分享面板，或复制只对已有 GitHub 仓库读权限的用户有效的私有链接。
- 「代理加速」默认关闭。开启后比较 GitHub 直连、GH-Proxy 和 GHFast 的可用速度，失败时回退 GitHub API。代理只处理带短时链接的加密分块。
- 大文件下载优先分块写入浏览器临时文件。当临时存储不可用时，内存模式最多处理 64 MiB。

## Cloudflare Pages 部署

Cloudflare Pages 的 Git 集成使用生产分支 `main`、构建命令 `pnpm build:cloudflare`、输出目录 `dist`。项目构建时需使用 Node.js 24。Cloudflare 产物使用站点根路径，支持刷新 `/drive`。

也可用 GitHub Actions 直接部署现有 Pages 项目 `mdsk`。在仓库 Actions Variables 中配置 `CLOUDFLARE_ACCOUNT_ID`，在 Actions Secrets 中配置具有 Cloudflare Pages 编辑权限的 `CLOUDFLARE_API_TOKEN`。选择其中一种自动部署方式即可。

## 浏览器扩展

运行 `pnpm build:ext` 后产物位于 `dist-ext/`。Chrome 在「扩展程序 → 开发者模式 → 加载已解压的扩展程序」中选择该目录。扩展包含新标签页桌面、剪藏弹窗和后台搜索建议代理。

正式版 Release 同时提供 ZIP 与 RSA/SHA-256 签名的 CRX3，当前固定扩展 ID 为
`eebbmnggihhbaeejkhdinnbilelbmaef`。本地签名可先生成 ZIP，再运行：

```bash
node scripts/crx3.mjs pack --zip extension.zip --key extension.pem --out extension.crx
node scripts/crx3.mjs verify --crx extension.crx --manifest dist-ext/manifest.json
```

签名私钥只能放入被忽略的 `.private/` 目录或 GitHub Actions 的 `CRX_PRIVATE_KEY`
Secret，禁止提交到仓库。Chrome 稳定版可能受侧载策略限制；ZIP 开发者模式安装仍作为兼容方案保留。

### Firefox 说明

`public/manifest.json` 通过 `browser_specific_settings.gecko.id`
（`minimal-desktop@qq5855144.github.io`）固定了附加组件 ID。Firefox 按页面 origin 保存位置等站点权限，
而扩展页面的 origin 是 `moz-extension://<UUID>/`；只有 ID 固定，UUID 才能跨重启保持一致，已授予的位置权限才会被复用。

注意 `about:debugging#/runtime/this-firefox` 的「临时载入附加组件」在关闭 Firefox 时会被卸载，
Firefox 不保证保留该临时附加组件的 UUID 映射，重新载入后地址仍可能变化并重新询问位置授权。
需要持久保留权限时，请安装签名后的 XPI：Release 里的 `minimal-desktop-firefox-v*.xpi`
由 CI 通过 AMO 的 **unlisted** 渠道签名并即时返回（不进人工审核队列，也不会出现在
addons.mozilla.org 商店，仅随本仓库 Release 分发）。安装后附加组件 ID 与
`moz-extension://<UUID>/` 跨重启保持不变，位置授权确认一次即可长期复用。

Firefox 不支持 Chrome MV3 的 `background.service_worker`，因此 `public/manifest.json` 的
`background` 同时声明 `scripts`（Firefox 事件页）与 `service_worker`（Chrome Service Worker）；
若只声明 `service_worker`，Firefox 会判定清单无效并提示附加组件已损坏。
如果 Release 中没有 `.xpi` 文件，说明仓库 Secrets 未配置 `FIREFOX_API_KEY` / `FIREFOX_API_SECRET`，
此时请按上面的临时测试方式载入解压后的 `manifest.json`（Firefox 正式版不允许安装未签名 XPI）。

该产物由 `.github/workflows/extension-build.yml` 的 `sign-firefox-unlisted` job 生成，
与 listed 发布共用 `FIREFOX_API_KEY` / `FIREFOX_API_SECRET` 两个 Secrets。本地也可以自行签名
（`web-ext` 不在项目依赖中，下面用 `npx` 临时拉取 v8）：

```bash
pnpm build:ext
npx --yes web-ext@8 sign --source-dir dist-ext --artifacts-dir xpi-artifacts --channel unlisted \
  --api-key "$FIREFOX_API_KEY" --api-secret "$FIREFOX_API_SECRET"
```

Web 版默认不执行第三方 JSONP 搜索建议脚本。如需 Web 搜索建议，可在构建时把 `VITE_SUGGEST_API_URL` 指向同源 JSON API；响应格式为 `{ "suggestions": ["..."] }` 或 `{ "data": ["..."] }`。

## 网页剪藏用户脚本

不安装浏览器扩展时，也可以安装 [`minimal-desktop-clipper.user.js`](./public/minimal-desktop-clipper.user.js)。在 Tampermonkey 或 Violentmonkey 中导入脚本后，普通 HTTP(S) 网页右下角会显示当前网站 favicon 按钮；按钮闲置 1.8 秒后自动向右贴边，悬停时展开。点击后会打开 Web 版 Minimal Desktop，并显示预填的“添加应用”确认框。

在线安装地址：`https://qq5855144.github.io/Minimal-Desktop/minimal-desktop-clipper.user.js`

剪藏数据通过 URL fragment 传递，不会发送给 GitHub Pages 服务器；Minimal Desktop 读取后会立即清除 fragment。仅接受 HTTP(S) 页面地址。

## 本地开发

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm check
```

`pnpm check` 依次执行 TypeScript、Biome、Vitest、Web 构建和扩展构建，CI 使用同一组质量门禁。

后续演进计划见 [docs/ROADMAP.md](docs/ROADMAP.md)；安全问题报告方式见 [SECURITY.md](SECURITY.md)。

## 小技巧

- 长按图标后保持不动可编辑；继续移动则无缝切换为拖拽
- 先建好文件夹再逐一拖入，批量整理更快
- 隐私桌面内同样支持长按拖拽排序
- 上传动态 GIF 可获得动态壁纸效果
- 编辑应用时可粘贴图片 URL 替换默认 favicon
