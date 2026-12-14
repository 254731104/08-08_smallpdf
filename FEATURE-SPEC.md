# Smallpdf PDF 工具集 · 网站功能需求文档 v1.0

> 目标网站：smallpdf.com（月访问约 4440 万，SimilarWeb 2026-09；年营收约 $1100 万；30+ 工具页 SEO 矩阵）
> 项目目录：`08-smallpdf-PDF工具集`，产物目录：`site/`
> 技术基线：纯静态 HTML + 原生 CSS + 原生 JS，零构建，零后端，PDF 处理在浏览器本地完成（pdf-lib / jsPDF CDN 或本地库），localStorage 存储，Cloudflare Pages 直接部署
> 制定日期：2026-12-10

---

## 1. 项目定位与复刻边界

### 1.1 一句话定位
一套在浏览器本地运行的 PDF 小工具矩阵：合并、拆分、压缩、旋转、图片转 PDF、PDF 转图片，每个工具独立 SEO 页面，免费额度 + Pro 演示的 Freemium（免费增值）结构，文件不上传服务器。

### 1.2 复刻目标（与参考站一致的功能点）
| 参考站功能 | 是否复刻 | 实现方式 |
|---|---|---|
| PDF 合并（多文件按顺序） | ✅ | `pdf-lib`：创建空 PDF → `copyPages` 逐文件插入 → 按需排序 |
| PDF 拆分（按页范围导出） | ✅ | `pdf-lib` 加载 → 解析页范围 → 新 PDF 复制指定页 |
| PDF 压缩（简化演示） | ⚠️ 简化 | 不真正重编码流对象，而是「图片降采样 + 元数据清理 + 重复页去重」的演示算法，结果页明确标注压缩为演示模式 |
| PDF 旋转 | ✅ | 遍历页面设置 `page.setRotation(degrees(90|180|270))` |
| 图片转 PDF（多图合成） | ✅ | `jsPDF` 或 `pdf-lib` 嵌入 JPEG/PNG，按 A4 自适应缩放并居中 |
| PDF 转图片（首页预览） | ⚠️ 简化 | 首页缩略图预览 + 导出第一页为 PNG（依赖 `pdf.js` CDN 渲染，若无库则提供浏览器打印降级） |
| 30+ 工具页矩阵 | ⚠️ 子集 | 实现 6 个核心工具页，每页独立 SEO 与 URL |
| Freemium 每日次数限制 | ✅ | 免费版每天 ≤2 次操作，localStorage 计数，跨日重置 |
| Pro 订阅 $15/月 | ❌（演示） | 仅状态演示与升级引导，无真实支付/后端 |
| 文件云处理 / 账号 / OCR / eSign | ❌ | 依赖后端，改为本地处理 + 升级引导 |
| 广告位 | ✅ | 预留 AdSense 容器位（`enabled=false` 时不渲染脚本），对齐原站广告变现 |

### 1.3 合理补充的需求（参考站未明确但本站增强）
- **本地隐私承诺**：所有 PDF 字节流仅在浏览器内存中处理，never 上传，faq/privacy 页明确写出。
- **深浅双主题**：对齐 qrcode-ai 主题系统，跟随系统 + 手动切换。
- **降级路径**：若 CDN 库加载失败（离线/被墙），显示「Library unavailable — use browser print to PDF」按钮，调用 `window.print()` 打印当前预览为 PDF，保证核心链路不断。
- **SEO 静态化**：每个工具页有独立 title/description/JSON-LD，正文为纯文本（AdSense 爬虫可读），工具交互不依赖文本索引。
- **操作结果反馈**：每次操作完成显示「文件大小变化 / 页数 / 耗时」信息条，增强可信度。

---

## 2. 页面结构（Sitemap）

| 路径 | 页面 | 职责 |
|---|---|---|
| `/index.html` | 首页 | 6 个工具卡片入口矩阵 + 一句话价值主张 + 使用统计文本 |
| `/compress-pdf.html` | 压缩 PDF | 工具页：上传 → 演示压缩 → 下载 |
| `/merge-pdf.html` | 合并 PDF | 工具页：多文件上传 → 拖拽排序 → 合并下载 |
| `/split-pdf.html` | 拆分 PDF | 工具页：单文件 → 页范围输入 → 导出 |
| `/rotate-pdf.html` | 旋转 PDF | 工具页：单文件 → 旋转角度 → 导出 |
| `/jpg-to-pdf.html` | 图片转 PDF | 工具页：多图上传 → 排序 → 合成 PDF |
| `/pdf-to-jpg.html` | PDF 转图片 | 工具页：上传 PDF → 首页预览 → PNG 下载 |
| `/pricing.html` | 定价 | Free vs Pro（$15/月演示）功能对比与 Freemium 转化 |
| `/about.html` | 关于 | 站点故事、本地处理原理、库依赖说明 |
| `/faq.html` | FAQ | 常见问题 + FAQPage JSON-LD |
| `/contact.html` | 联系 | 站内联系表单（`mailto:` 站内路由） |
| `/404.html` | 404 | 自定义错误页，含工具矩阵返回入口 |
| `/privacy.html` `/terms.html` | 法律页 | 隐私政策 / 服务条款 |

配套静态文件：`robots.txt`、`sitemap.xml`、`llms.txt`、`llms-full.txt`、`ads.txt`（注释占位）、`assets/css/tokens.css` + `site.css` + `tools.css`、`assets/js/core.js`（通用上传/存储/限额）+ 6 个工具页脚本、`assets/vendor/`（pdf-lib / jsPDF / pdf.js 本地副本或 CDN 链接配置）、`site.config.json`。

---

## 3. 核心功能详细需求

### 3.1 通用上传组件（F-00）
- 统一拖拽区：`<input type="file" multiple accept=".pdf,image/*">` + 整页 `dragover`/`drop` 事件。
- 校验：PDF 文件魔数检查（前 4 字节 `%PDF`），单文件 ≤ 25MB，合并任务总大小 ≤ 50MB。
- 上传后显示文件卡片列表（名称 / 大小 / 页数（异步读取）/ 删除按钮），合并与图片转 PDF 支持拖拽排序（`draggable` + `dragstart/dragover/drop`）。
- 校验失败逐条中文提示，不阻断其他文件。

### 3.2 PDF 合并（F-01，merge-pdf）
**输入**：≥2 个 PDF 文件，拖拽确定顺序。
**处理流程**：
1. `PDFDocument.create()` 创建目标文档。
2. 依次 `PDFDocument.load(bytes)`，遍历 `copyPages(src, src.getPageIndices())` 插入目标。
3. `target.save()` 生成 `Uint8Array` → `Blob('application/pdf')` → `URL.createObjectURL` → `<a download="merged.pdf">`。
**输出**：单个 PDF，页数 = 各源文件页数之和，保持原页面尺寸。
**交互**：「Merge PDFs」按钮 → 进度条（按文件数步进）→ 成功后显示「Merged N pages from M files」+ 下载按钮 + 再次上传。

### 3.3 PDF 拆分（F-02，split-pdf）
**输入**：1 个 PDF + 页范围字符串（如 `1-3,5,8-`）。
**解析规则**：逗号分隔片段；`a-b` 含端点；`a-` 表示 a 至末页；`-b` 表示首页至 b；单数字为单页；越界自动 clamp，空片段忽略；支持「Extract all pages」快捷选项。
**处理**：新建 `PDFDocument`，按 1-based 页码转 0-based 索引 `copyPages`，保存下载，文件名 `split-pages-<范围>.pdf`。
**交互**：上传后显示总页数 → 输入框 placeholder 示例 → 实时解析预览「将提取第 1,2,3,5,8,9,10 页」→ 确认导出。

### 3.4 PDF 压缩（F-03，compress-pdf，简化演示）
**算法（本地演示，非真实流重编码）**：
1. `PDFDocument.load(bytes, {updateMetadata:false})` 跳过元数据更新。
2. 遍历内嵌图片 XObject：若存在 `DCTDecode` 图像且宽高 > 1600px，标记为可降采样对象（演示中仅在结果说明列出，不实际替换字节以避免破坏文档）。
3. 检测连续重复页面（页面内容流哈希相同）→ 删除重复页，仅保留首页。
4. 输出 `save({useObjectStreams:true})` 启用对象流压缩。
5. 结果条展示「Original: X KB → Output: Y KB（减少 Z%）」；若 Z ≤ 0，明确提示「演示模式：此文件无法通过简化算法缩小，真实压缩需专业版」并给出 Pro 引导。
**Freemium**：每次点击计 1 次操作（3.8 节）。

### 3.5 PDF 旋转（F-04，rotate-pdf）
- 单文件上传后显示缩略图预览（若 pdf.js 可用）与页码列表（支持「All pages」或指定页码）。
- 角度选择 90° CW / 90° CCW / 180°，对选定页调用 `page.setRotation(degrees(original + delta))`。
- 导出文件名 `rotated.pdf`，结果条显示旋转页数。

### 3.6 图片转 PDF（F-05，jpg-to-pdf）
- 多图上传（JPG/PNG/WebP，≤10MB/张），排序后逐张处理。
- 页面尺寸统一 A4（595.28×841.89 pt），图片等比缩放至页内留 20pt 边距并居中；JPG 直接 `embedJpg`，PNG 用 `embedPng`。
- 选项：页面方向 Portrait/Landscape、是否每张一页（默认）、边距大小（0/10/20pt）。
- 导出 `images-to-pdf.pdf`，结果条显示页数与总大小。

### 3.7 PDF 转图片（F-06，pdf-to-jpg，简化）
- 上传 PDF 后读取页数；仅在 pdf.js 加载成功时渲染第一页到 Canvas（`scale=1.5`），显示预览。
- 导出：Canvas `toDataURL('image/png')` 下载 `pdf-page-1.png`。
- pdf.js 不可用时的降级：显示「Preview unavailable offline — use browser print」按钮与说明文本，引导用户用浏览器自带打印功能。
- 明确说明「Free version exports the first page only」，多页导出为 Pro 演示引导。

### 3.8 Freemium 次数墙与 Pro 演示（F-07）
- 每次工具操作成功（点击执行按钮）后 `usage.count += 1`，写入 localStorage。
- 每日限额 2 次；达到上限时执行按钮禁用并显示升级卡片：「Free limit reached — 2 operations/day. Upgrade to Pro ($15/mo demo) for unlimited.」
- 日期判定：`new Date().toISOString().slice(0,10)` 与存储日期比较，跨日自动重置 count=0。
- Pro 演示状态存 `smallpdf-pro-demo`：置为 `active` 时解除次数墙与「仅首页」限制，但所有页面显著标注 **Demo mode — no real subscription**.
- pricing 页提供「Activate demo」按钮切换该状态，便于验收与展示，不产生真实支付。

**快捷键**：`Ctrl+O` 触发上传；`Ctrl+Enter` 执行当前工具；`Esc` 清空文件列表；工具页间用顶部导航切换。

---

## 4. 数据存储设计

| 存储项 | Key | 结构 | 上限 |
|---|---|---|---|
| 主题 | `smallpdf-theme` | `"light"|"dark"` | — |
| 操作历史 | `smallpdf-history` | `[{tool,fileName,fileSize,pages,resultSize,createdAt}]` | 20 |
| Pro 演示状态 | `smallpdf-pro-demo` | `"active"|"inactive"` | — |
| 当日次数 | `smallpdf-usage` | `{date:"YYYY-MM-DD", count:0..2}` | — |
| 上次工具偏好 | `smallpdf-last-tool` | 工具页路径字符串 | — |
| 转换选项 | `smallpdf-options` | `{orientation,margin,quality,rotation}` | — |

- 文件二进制不写入 localStorage，仅存文件名、大小、页数等元数据。
- 所有读写包 try/catch，隐私模式下静默降级为内存存储，不报错。
- 首页工具卡片底部展示「Processed locally · N operations today」由 history/usage 计算。

---

## 5. 响应式体验

| 断点 | 布局 |
|---|---|
| ≥1200px | 首页 3 列工具卡片网格；工具页左上传区（60%）+ 右说明/选项栏（40%） |
| 900–1199px | 工具卡片 2 列；工具页上下堆叠，选项栏折叠为手风琴 |
| 768–899px | 工具卡片 2 列窄卡；上传区全宽 |
| <768px | 工具卡片单列；上传区全宽，文件列表可横向滑动；执行按钮固定底部；次数墙升级卡片居中弹层 |

- 触屏：拖拽排序改用上移/下移按钮（pointer events 下 DnD 体验差），保留按钮替代方案。
- 键盘：全站 Tab 可达，`focus-visible` 描边清晰；文件上传区支持 Enter/Space 触发。
- 减少动画偏好时关闭进度条与卡片过渡动画。

---

## 6. SEO 与变现结构

- 每页 `<title>`、`<meta description>`、canonical、OG/Twitter 卡片齐全；6 个工具页采用「Merge PDF Free — Combine PDF Files Online」式关键词标题，域名用 `*.pages.dev`（上线后替换）。
- JSON-LD：首页 `WebSite` + `SoftwareApplication`；6 个工具页各 `WebApplication` + `HowTo`（含 step 数组）；faq 页 `FAQPage`。
- 每页正文含 ≥300 词纯文本说明（AdSense 爬虫可读），工具页包含「如何使用 / 为什么选择 / 常见问题」三段式文本，不依赖 JS 渲染。
- `sitemap.xml` 收录全部 13 页；`robots.txt` 用绝对 URL 指向 sitemap。
- `llms.txt` / `llms-full.txt` 提供 GEO 摘要与工具矩阵清单。
- AdSense 位：首页工具卡片之间、工具页结果区下方、faq 页底部，容器占位；`site.config.json` 中 `adsense.enabled=false` 时不注入脚本。
- Affiliate 位：pricing 页「推荐办公软件」区块（占位链接）。
- 内链策略：每个工具页底部互链其余 5 个工具，形成工具矩阵权重传递。

---

## 7. 验收标准（Definition of Done）

| 编号 | 检查项 | 通过条件 |
|---|---|---|
| A1 | 合并 | 上传 2 个各 2 页 PDF，合并后为 4 页且顺序正确 |
| A2 | 拆分 | 输入 `1-2,4` 导出 3 页，页码与输入一致 |
| A3 | 压缩演示 | 结果条显示体积变化或明确的演示模式提示，不出现 JS 错误 |
| A4 | 旋转 | 90° 旋转后预览页面方向改变，导出 PDF 可正常打开 |
| A5 | 图片转 PDF | 3 张图片生成 3 页 A4 PDF，图片居中未裁切 |
| A6 | PDF 转图片 | 首页预览可见，导出 PNG 文件可打开；无库时显示降级提示 |
| A7 | 次数墙 | 连续 2 次操作后按钮禁用并出现升级卡片；改日期后重置 |
| A8 | Pro 演示 | 激活 demo 后次数墙解除且页面有 Demo mode 标注 |
| A9 | 本地存储 | 刷新后主题/历史/当日次数保留，无报错 |
| A10 | 响应式 | 375px 与 1440px 下无横向溢出，移动端可执行工具 |
| A11 | SEO | 每页有 JSON-LD，sitemap 收录全部页面，正文 ≥300 词 |
| A12 | 占位符 | 全站 `__XXX__` 命中数 = 0 |
| A13 | 线上验证 | Cloudflare Pages 部署后首页与 6 个工具页均 200，核心流程浏览器实测通过 |

---

## 8. 交付物清单

- `site/index.html` 及 12 个页面 HTML（6 个工具页 / pricing / about / faq / contact / privacy / terms / 404）
- `site/assets/css/`（tokens.css / site.css / tools.css）
- `site/assets/js/`（core.js / merge.js / split.js / compress.js / rotate.js / jpg-to-pdf.js / pdf-to-jpg.js / storage.js / theme.js）
- `site/assets/vendor/`（pdf-lib / jsPDF / pdf.js 本地副本，或 CDN 配置于 `site.config.json`）
- `site/sitemap.xml`、`robots.txt`、`llms.txt`、`llms-full.txt`、`ads.txt`
- `site.config.json`（品牌 / URL / 广告 / 库源配置）
- 部署后线上 URL
