# 接入图鉴与模型

## 导入与下载图鉴

每行一个 JSON 对象，编码 UTF-8。按父节点在前、子节点在后的顺序排列。所有行必填 `category`（动物或植物）、`rank`（界、门、纲、目、科、属、种）、`latin`、`title` 和 `source`。来源字段可写出处链接、署名和许可。除界外还要填 `parentLatin`、`parentRank`。种必须挂在属下。可选字段有 `body`（介绍）、`habitat`（生境）、`traits`（形态）。

用下面这行理解文件结构。请将自己的已授权数据放在仓库外，换成对应出处，再导入。

```json
{"category":"动物","rank":"界","latin":"Animalia","title":"动物界","source":"填写此次数据采用的出处与许可"}
```

```sh
python scripts/import_catalog.py --check your-catalog.jsonl
python scripts/import_catalog.py your-catalog.jsonl --login admin
python scripts/import_catalog.py https://your-host.example/catalog.zip --login admin
```

`--check` 检查输入结构。正式导入时按提示输入有图鉴管理权限的账号密码，也可通过 `SENZHI_IMPORT_PASSWORD` 提供。通过 `--server` 指定另一个部署地址。脚本先调用 `POST /api/auth/login` 建立会话，再向 `POST /api/catalog/import` 逐行发送对象。请求携带当前会话 Cookie 和 `X-Senzhi: 1`。管理员可直接在 Web 界面查看或编辑结果。

匹配键是类群、等级和学名，学名比较忽略大小写。匹配时整行更新，省略介绍、生境或形态会清空相应字段。每行单独提交，出错会报告行号，修正后可重新运行。界面中的物种数据下载和 `GET /api/catalog.zip` 均从当前库生成 ZIP。包中的 `catalog.jsonl` 可再次导入，另附物种和分类路径、关联资料、本地照片索引、原始参考文献、上级分类节点五张 CSV 和阅读说明。媒体与用户记录独立保存。

## 文本与视觉模型

在启动后端的终端设置 `SENZHI_INFERENCE_URL`（服务根地址）、`SENZHI_TEXT_MODEL` 和/或 `SENZHI_VISION_MODEL`，然后重启。模型名称应与提供方实际返回的名称一致。前端通过 `GET /api/ai/models` 查看可用状态。

- 后端从模型服务的 `GET /api/tags` 的 `models[].name` 获取名称。
- 推理使用 `POST /api/chat`，发送 `model`、`messages`、`stream: false` 及生成参数。视觉消息将经尺寸处理的图片放进 `messages[].images`（Base64），并用 `format` 指定 JSON Schema。
- 模型返回 `{"model":"你的模型名","done":true,"message":{"content":"回答"}}`。视觉模型的 `content` 为符合所请求 Schema 的 JSON **字符串**。物种候选含中文名、学名和 0–100 的整数置信度。目标计数使用 0–1000 的框坐标。可选的 `GET /api/ps` 用于展示运行设备。
- 可以在 [OllamaClient](../backend/java/cn/senzhi/ai/OllamaClient.java) 替换提供方协议。词条检索和指南关键词匹配可以独立运行。仓库中的 [视觉协议](../backend/java/cn/senzhi/ai/VisionPrompts.java) 定义任务字段。

### 选择文字问答、照片识别和文生图的供应商

在项目根目录打开 `model-config`。一个功能用一个文件，可以分别选择厂商、模型和密钥。

| 实际操作 | 在哪里填 | 哪个服务读取 |
| --- | --- | --- |
| 在自然问答里输入问题，生成文字 | `model-config/text.json` | Java 将问题、图鉴资料和对话历史交给 FastAPI，FastAPI 请求文字模型 |
| 上传照片识别动植物、无人机计数，或带图提问 | `model-config/vision.json` | Java 处理照片像素，直接请求视觉模型 |
| 写一句描述生成一张图片 | `model-config/image-generation.json` | FastAPI 的 `POST /v1/images/generations` |

本地已准备好这三个文件。组员首次克隆仓库时，在项目根目录的 PowerShell 执行下面的命令，从公开模板生成自己的配置。实际填写密钥的三个 JSON 文件均由 Git 忽略。

```powershell
foreach ($name in 'text','vision','image-generation') {
    $file = "model-config/$name.json"
    if (!(Test-Path $file)) { Copy-Item "model-config/$name.example.json" $file }
}
```

**怎样添加和切换。** 文件中 `providers` 是保存的供应商列表。`active` 是当前选中的名字，须与列表中某一项的名字完全一致。可以保留多家，切换时只改 `active`。演示版文字问答已预选 DeepSeek 官方，在这一项填写 `apiKey` 即可。照片识别和文生图默认留空，按实际接入的服务填写。

| 一个供应商里要填什么 | 填写内容 |
| --- | --- |
| `url` | 完整的 HTTP 接口地址，包含服务商要求的路径或版本号。云端使用 HTTPS，本机服务可使用回环 HTTP。 |
| `apiKey` | 这家服务给你的密钥。免密的本机服务可留空。 |
| `model` | 供应商控制台列出的实际模型 ID。显示名称可以自由取。 |
| `protocol` | 按供应商文档选接口格式。下表给出内置选项。 |
| `headers`、`options`（可选） | 添加请求头和额外的 JSON 请求参数。例如设备要求 `api-key` 请求头时，可留空 `apiKey`，在 `headers` 中填写该头。 |

**例一，使用 DeepSeek 官方。** 打开 `text.json`，把第一处 `"active": ""` 改成 `"active": "DeepSeek 官方"`，然后到同名那一项的 `apiKey` 粘贴自己的密钥。模板已经写好完整地址和 `deepseek-flash`。需要用同一模型看照片时，在 `vision.json` 单独做一次；只想用文字问答时，填写第一个文件即可。DeepSeek 官方提供的 Flash 模型支持文字及图片输入。[创建 API Key](https://platform.deepseek.com/api_keys) · [文字问答](https://api-docs.deepseek.com/zh-cn/) · [图像理解](https://api-docs.deepseek.com/zh-cn/guides/vision/)

**例二，使用其他供应商。** 在 `text.json` 或 `vision.json` 中选中“我的供应商”，填入对方的完整接口、密钥和模型名。下面示例地址需要换成你自己的。也可以复制这一项另取名字，保留两家供应商。采用同一种协议的服务，换供应商时无需改业务代码。

```json
{
  "active": "实验室网关",
  "providers": {
    "实验室网关": {
      "protocol": "chat-completions",
      "url": "https://models.example.org/v1/chat/completions",
      "model": "供应商给的模型ID",
      "apiKey": "你的密钥"
    }
  }
}
```

| `protocol` | 可用功能 | `url` 通常以什么结尾 |
| --- | --- | --- |
| `chat-completions` | 问答、识图 | `/chat/completions`。识图模型须支持图片输入。 |
| `responses` | 问答、识图 | `/responses`。消息走 `input` 字段，照片走 `input_image`。 |
| `anthropic-messages` | 问答、识图 | `/v1/messages`。程序自动设置 `x-api-key` 和 API 版本。 |
| `gemini` | 问答、识图 | `/v1beta/models/实际模型名:generateContent`。程序自动设置 `x-goog-api-key`。 |
| `ollama` | 问答、识图 | `/api/chat`。本机可填 `http://127.0.0.1:11434/api/chat`，模型须已安装。 |
| `images` | 文生图 | `/images/generations`。支持返回 `data` 或 `images`，每项包含 `url` 或 `b64_json`。供应商使用 `image_size` 时可设置 `"sizeField": "image_size"`。 |
| `custom-json` | 三项均可 | 填服务商的完整 POST 地址。用 `body` 指定请求结构，用 `resultPath` 指定响应中结果的位置。 |

**例三，厂商有自己的字段。** 假设文生图服务要求发送 `{"description":"一片银杏叶","engine":"模型ID"}` 并返回 `{"result":{"picture":"https://…"}}`。在 `image-generation.json` 里选一个供应商，把该项写成下面这样。地址和字段均按真实供应商文档填写。

```json
{
  "protocol": "custom-json",
  "url": "https://models.example.org/draw",
  "model": "你的绘图模型",
  "apiKey": "",
  "body": {"description": "$prompt", "engine": "$model"},
  "resultPath": "/result/picture"
}
```

问答可用 `$messages`（完整多轮消息）、`$prompt`、`$model`、`$schema`、`$maxTokens`；识图另有 `$image`（JPEG 的 Base64）。自定义接口若要遵守图鉴检索或物种识别的输出结构，应把 `$messages` 或 `$schema` 传给服务端。文生图可用 `$prompt`、`$model`、`$size`。占位符须单独作为一个 JSON 值。`resultPath` 采用 JSON Pointer，例如 `/choices/0/message/content`。自定义模板支持同步 JSON POST。需要 OAuth 刷新、动态签名或任务轮询的供应商，可先由自己的网关完成这些步骤，再在这里填网关地址。

**启动和验证。** 从项目根目录打开 PowerShell。只用照片识别时，直接执行第 2 步。

1. 问答或文生图需要启动 Python。首次安装依赖，随后运行 FastAPI 并保留窗口。

   ```powershell
   python -m pip install -r backend/python/requirements.txt
   python -m uvicorn cloud_models:app --app-dir backend/python --host 127.0.0.1 --port 18701
   ```

2. 在项目根目录另开一个 PowerShell，运行 `java -jar .\target\senzhi.war`。看到 `Started Application` 后打开[平台首页](http://127.0.0.1:18690/)。自然问答选“生成模型”；在“植物识别”选“视觉模型”，上传 JPEG 或 PNG。带图提问也使用 `vision.json`。
3. 文生图在 [FastAPI 接口页](http://127.0.0.1:18701/docs) 展开 `POST /v1/images/generations`，点 **Try it out**，输入 `{"prompt":"一片扇形银杏叶，白色背景"}` 后点 **Execute**。成功时看 `data[0].url` 或 `data[0].b64_json`。只试生图时可跳过第 2 步。
4. 修改配置后，在对应窗口按 `Ctrl+C` 再启动。切换文字模型时重启 Java 和 FastAPI，切换识图模型时重启 Java。改配置无需重新打包。

读实现时，问答看 [text_chat.py](../backend/python/text_chat.py)，照片识别看 [VisionProvider.java](../backend/java/cn/senzhi/ai/VisionProvider.java)，文生图看 [image_generation.py](../backend/python/image_generation.py)。旧部署仍可通过环境变量启动。选中 JSON 配置中的供应商时，使用该项的模型和密钥。

## 自定义声音、图像与个体识别

在识别页选择「馆藏样本 · 特征匹配」会使用 Java 本地比对。照片需要本机保留的馆藏样本，个体比对需要先登记自己的动物照片。鸟声使用库中保存的参考特征，录音播放取决于本机保留的音频。上传 MP3 时需要 FFmpeg，Windows 可将解码器放在 `.runtime/bird-audio/bin/ffmpeg.exe`。

选择「外部识别接口」时，把 `SENZHI_RECOGNITION_URL` 设置为你实现的完整 HTTP POST 地址。服务收到一个 JSON 对象，`content` 是上传附件的 Base64 内容，`mime` 例如 `audio/wav` 或 `image/png`，`category` 可取声音辨识、动物识别、植物识别或动物个体比对。只向你信任的模型服务发送附件。

返回 HTTP 200 和 JSON。声音或物种分类返回模型名和最多三个候选。这里的 `score` 为 0–1。下面使用占位文字演示字段。

```json
{"model":"your-classifier","evidence":"模型提供的判断依据","candidates":[{"name":"候选中文名","latin":"候选学名","score":0.82}]}
```

个体比对返回 `{"model":"your-matcher","individual":"你库中的编号","candidates":[]}`。后端依据已公开图鉴核对名称，把识别任务、候选和复核关系保存在自己数据库内。未配置接口或远端失败时，识别历史会保留失败原因。

## 可选底图

平台默认读取 `database/basemaps/course.json`。要切换底图，可把 `SENZHI_BASEMAP_FILE` 设为另一个本机 JSON 的路径。对象包含 `attribution`（显示在地图上的来源与许可）或 `sources`（每条为名称和来源网址），以及 `features`。每个要素依次是图层类型、名称、经纬度边界框、折线数组。图层类型与绘制规则见 [basemap.js](../frontend/pages/field/basemap.js)。未接入底图时使用坐标、点位及调查区域业务图层。
