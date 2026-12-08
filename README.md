# 森知 · 野生动植物识别与知识服务平台

森知把物种图鉴、图像与声音识别、专家复核、野外观察和社区记录放进同一套工作流。仓库包含前后端源码、安卓安装包、本地课程数据库、图鉴照片、示例录音和调查附件。

## 前端与后端

- 双击 [frontend/index.html](frontend/index.html) 可预览首页。搜索表单、顶部导航和八个功能入口直接写在这个文件。启动后，[home.js](frontend/pages/home/home.js) 用 `GET /api/home` 返回的数据填入照片、计数和列表。首页外观看 [home.css](frontend/pages/home/home.css)。
- [frontend/](frontend/) 存放浏览器前端。登录页分为 [login.html](frontend/login.html)（账号、密码、按钮）、[auth.css](frontend/pages/auth/auth.css)（布局和颜色）、[auth-form.js](frontend/pages/auth/auth-form.js)（校验和提交）。注册和找回密码分别在 [register.html](frontend/register.html) 和 [reset.html](frontend/reset.html)。
- [backend/java/](backend/java/) 存放 Java 服务。登录请求先到 [AuthController.java](backend/java/cn/senzhi/AuthController.java)，再由 [Accounts.java](backend/java/cn/senzhi/Accounts.java) 验证账号。
- [backend/resources/](backend/resources/) 存放应用配置、建表 SQL 和 MyBatis 映射。[android/](android/) 存放安卓客户端。
- 在项目根目录执行 Maven 命令，根目录的 [pom.xml](pom.xml) 将前后端打包为同一个可运行的 WAR。

界面控件写在对应的 HTML，JS 读取和提交数据、绑定事件。专用样式放在相应的页面目录。全站字体和基础排版看 [shared-typography.css](frontend/css/base/shared-typography.css)，颜色、字体族和尺寸变量看 [shared-theme.css](frontend/css/base/shared-theme.css)。

### 跟着登录读一次

1. 双击打开 `frontend/login.html`，可以直接看到完整表单。在编辑器中搜索 `name="login"` 和 `name="password"`，它们对应浏览器里的两个输入框。
2. 在 [auth-form.js](frontend/pages/auth/auth-form.js) 找到 `form.onsubmit`。点击登录后，脚本读取这两个字段，检查是否填写，再通过 [api.js](frontend/api.js) 向 `POST /api/auth/login` 发送 JSON。后端确认身份后，页面跳转到工作台或登录前要访问的页面。
3. 要实际登录，按下文运行 Java 服务，然后打开 <http://127.0.0.1:18690/login.html>。已有的 <http://127.0.0.1:18690/#login> 也能进入同一份表单。

### 其他页面的 HTML 在哪里

页面按业务放在 [frontend/pages/](frontend/pages/)。例如，社区发帖的标题和正文在 [compose.html](frontend/pages/community/compose.html)，同目录的 [compose.js](frontend/pages/community/compose.js) 负责提交。调查任务的名称、执行人和日期在 [task.html](frontend/pages/field/forms/task.html)，[record-editor.js](frontend/pages/editor/record-editor.js) 读取这些具名字段并保存。

在浏览器中右键一个控件，选择「检查」。沿父元素找到最近的 `data-view`，值给出仓库内的 HTML 路径和模板 ID。列表区域的 `data-source` 是本次查询使用的地址，表单的 `action` 指向提交接口。打开「网络」，点一条 `/api/` 请求，响应头 `X-Senzhi-Handler` 给出处理它的 Java 类和方法。查询参数、提交内容和 JSON 响应也在这里。调整文件名后，可运行 `python scripts/check-web-sources.py` 核对模板、模块、样式和 JSP 引用。

## 本地运行

### Windows 10/11 64 位演示

在有 Git 的电脑打开 PowerShell，选择一个磁盘空间充足的目录，执行以下命令。数据库分卷、素材、Java 运行环境和 Python 模型服务依赖会随普通克隆一次取回。

```powershell
git clone https://github.com/schrieeeffer/senzhi-platform.git
cd senzhi-platform
.\start-demo.cmd -ConfigureOnly
```

1. 用编辑器打开生成的 `model-config/text.json`，找到 `providers` 下的 `DeepSeek 官方`，把你自己的密钥填进该项的 `apiKey` 引号内并保存。已预选文字模型。照片识别使用 `vision.json`，文生图使用 `image-generation.json`，两者可以选用不同供应商。只演示图鉴、野外调查、社区或样本匹配时，可以跳过填写。
2. 双击根目录的 **start-demo.cmd**，或执行 `.\start-demo.cmd`。首次启动会在本机解压运行环境，校验并还原数据库到 `data/senzhi.mv.db`。后续启动直接打开已有数据库，你做的演示记录会保留。
3. 等终端出现 `Started Application` 后，打开 [森知首页](http://127.0.0.1:18690/)。要演示不同角色，打开 [演示账号表](demo/演示账号.tsv)，按表内账号和密码登录。自然问答的在线生成需要能访问所选供应商。
4. 将终端留着，演示结束时回到终端按 **Ctrl+C**。如出现终止批处理的提示，输入 `Y` 并回车。启动器同时管理 Java 平台和本地 FastAPI 模型服务。

### 已有 Java 环境或需要改代码

平台可以在项目根目录用 JDK/JRE 17 或 21 直接启动。仓库自带 [打好的 WAR](target/senzhi.war)，执行 `java -jar target/senzhi.war` 后打开同一网址。这个命令单独启动 Java；使用问答模型时，Windows 推荐上面的启动器，其他系统的模型服务启动方法见[接入指南](docs/integrations.md)。音频转码随附 Windows x64 版 FFmpeg。

修改前后端后运行 `mvn clean package` 重新生成 `target/senzhi.war`，需要 JDK 17 或 21、Maven 3.9 以及对应构建依赖。清理阶段会移除旧类和旧页面，中间文件放在 `target/build/`。原网址在重启后会载入更新的脚本和样式。

默认监听 `127.0.0.1:18690`。可用 `SENZHI_PORT` 和 `SENZHI_BIND` 调整端口和监听地址。使用自定义 `SENZHI_DATA` 目录会打开该目录自己的 H2 数据库，启动器内置演示库在默认 `data/` 目录还原。备份时，先关闭程序，然后复制整个 `data/` 目录。

### 用本地素材演示

在项目根目录运行 `java -jar .\target\senzhi.war`，保留这个终端，打开 [平台首页](http://127.0.0.1:18690/)。结束时回到终端按 `Ctrl+C`。已有课程数据库的电脑可以用本地演示账号登录。以下流程只需运行 Java。

| 想演示的操作 | 在页面上怎么做 |
| --- | --- |
| 查看能播放的录音 | 打开「声音辨识」，游客可直接试听馆藏样本。进入「浏览鸟声图鉴」，打开鸟种档案查看录音出处。 |
| 用自己的素材辨识 | 登录后打开声音或图像识别，选「馆藏样本 · 特征匹配」，上传录音或照片，再点开始。声音按频谱特征比对，图像按颜色分布比对。 |
| 比对同一个动物个体 | 先在「登记个体与照片」中填写名称、物种并上传照片，再进「个体比对」，用同一张照片提交，核对结果中的档案名称。 |
| 查看地图和导出 | 从调查任务打开地图看底图及点位。在物种图鉴中下载 ZIP，解压后可阅读物种、分类路径、来源及照片索引。 |

本地启动时会核对素材目录。图鉴的照片和录音筛选展示本机保留的文件，其他物种仍可按名称或学名检索。真实生成式问答、视觉模型推理与文生图按需填写文末的模型配置。无人机页面在配置视觉模型前，可以用「馆藏样本预览」演示计数结果及校正操作。

## 从哪里开始读

| 想修改什么 | 从这里开始 |
| --- | --- |
| 首页、登录、图鉴、工作台 | [前端路由](frontend/app.js) 分派页面，[api.js](frontend/api.js) 发送 GET 和 POST，[pages](frontend/pages/) 按业务放置 HTML、JS 和专用 CSS，[css](frontend/css/) 存放共用样式 |
| 图鉴检索和编辑 | [species-list.js](frontend/pages/atlas/species-list.js) → [AtlasController.java](backend/java/cn/senzhi/AtlasController.java) → [Directory.java](backend/java/cn/senzhi/Directory.java) |
| 登录、角色和记录可见性 | [Accounts.java](backend/java/cn/senzhi/Accounts.java)、[Store.java](backend/java/cn/senzhi/Store.java)、[MyBatis 映射](backend/resources/mappers/) |
| 识别、检索和多轮对话 | [Knowledge.java](backend/java/cn/senzhi/Knowledge.java)、[RecognitionGateway.java](backend/java/cn/senzhi/RecognitionGateway.java)、[ConversationService.java](backend/java/cn/senzhi/ConversationService.java) |
| 野外任务、点位和观察审核 | [Fieldwork.java](backend/java/cn/senzhi/Fieldwork.java)、[Workflows.java](backend/java/cn/senzhi/Workflows.java)、[offline-collection.js](frontend/pages/field/offline-collection.js) |
| 社区、评论和 JSP 观察页面 | [CommunityController.java](backend/java/cn/senzhi/CommunityController.java)、[ObservationServlet.java](backend/java/cn/senzhi/ObservationServlet.java)、[JSP](frontend/WEB-INF/jsp/) |
| 手机定位、拍照、文件下载 | [MainActivity.java](android/app/src/main/java/cn/senzhi/mobile/MainActivity.java)、[PortalGateway.java](android/app/src/main/java/cn/senzhi/mobile/PortalGateway.java) |

例如，要调整图鉴搜索结果，先在页面中打开「知识」并检索。浏览器开发者工具的网络面板会显示 `GET /api/list/species?q=...`。在 `AtlasController.searchSpecies` 找到入口，跟进 `Directory.search` 查看筛选、排序和分页。修改后用同一查询检查接口的 `total`、`rows`，再看页面是否显示一致。修改写入逻辑时也要用普通账号复测权限。

## 接入自己的数据和模型

在 [model-config](model-config/) 里分别填写文字问答（`text.json`）、照片识别（`vision.json`）、文生图（`image-generation.json`）的供应商、密钥和模型。每个功能都可以保存多家供应商，用 `active` 选择当前使用的一家。[填写示例与启动步骤](docs/integrations.md#选择文字问答照片识别和文生图的供应商)

图鉴接收本地 UTF-8 JSONL、本站导出的 ZIP 或自选的 HTTPS 数据地址。导入脚本使用 Python 3 标准库，登录后通过业务接口写入。首页、图鉴搜索、下载包都会读取同一数据库。数据格式、同步方式、模型请求与返回字段见[接入指南](docs/integrations.md)。

## 安卓客户端

安卓端复用 Web 界面，通过 WebView 与原生定位、相机和下载功能交互。在 Android Studio 打开 `android/`，选择本机 Gradle 8.14.3，安装 Android SDK Platform 35 和 Build Tools 35.0.0。也可在配置好 Android SDK 的命令行执行：

```sh
cd android
gradle :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:18690 tcp:18690
```

保持电脑上的后端运行，然后在 USB 调试设备打开应用。连接自建 HTTPS 站点时用 `gradle -PsenzhiBackendUrl=https://your-host.example :app:assembleDebug` 构建，证书须受设备信任。在项目根目录运行后端时，网页下载会读取本次调试构建的 APK。也可以将安装包放到 `android/senzhi-field.apk`；两处都有时取较新的文件。

## 组员协作

先 fork 仓库或在有写权限的克隆中创建功能分支。提交 PR 时写明改了哪个业务流程、如何复现和如何验证。项目代码采用 [MIT 许可](LICENSE)。自行导入的物种文本、照片、音频和接入的模型遵循各自许可，导入时请保留来源与署名。
