# 观点地图

**[打开网页版](https://kayshen-x.github.io/opinion-map/)**

读一篇文章，看看争议在哪里、谁持什么立场、理由出自哪一句。选完立场，轮到你回答两个问题。为什么这么想？什么证据会让你改变判断？

![观点地图分享图](web/art/share.jpg)

## 先试一篇

1. 打开网页，点示例中的「学生跳过了思考过程」，再点引用，原文会停在对应段落。
2. 选择「导入文章」，粘贴公开微信公众号文章、X 帖子或 X 长文的分享地址，也能拖入 Markdown、TXT、HTML、DOCX 和带文字层的 PDF。在地图页直接粘贴链接或文字也可以。
3. 检查正文预览。遇到缺段、验证码或登录要求，可以改为粘贴正文或导入已保存的文档。
4. 选择「生成观点地图」。点中间的分支看主张，点右侧节点看依据。在「我的思考」亲手写下理由和改变立场的条件。
5. 导出 PNG 只保存地图。导出 Markdown 包含引文、段落号和自己的思考。复制思考只带走所选立场与亲笔填写的内容。

页面提供两篇**虚构示例**，仅用于演示。首页的校园讨论由人工对照[示例原文](examples/校刊辩论-大学课堂.md)制作，不会在打开页面时调用模型。导入窗口的[四天工作制示例](examples/四天工作制.md)可用于测试不同分析方式。

## 使用自己的 API Key

在右上角「设置 → 分析方式」选择「自配 API Key」，选服务商和协议，核对地址、模型 ID 和密钥。保存前可测试连接。切换接口域名后，需要重新输入密钥。

| 接口协议 | 示例地址 | 认证 |
| --- | --- | --- |
| [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) | `https://api.anthropic.com/v1/messages` | `x-api-key` 和 `anthropic-version` |
| [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `https://api.openai.com/v1/chat/completions` | Bearer |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) | `https://api.openai.com/v1/responses` | Bearer |

- 支持完整端点、含版本的 Base URL 和自定义兼容网关。选择协议时自动替换路径末尾的 `/chat/completions`、`/responses` 或 `/messages`。服务端须实现你选的协议，模型 ID 以自己的账号为准。另有[DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/)和通义千问预设。
- 浏览器直连所选地址，要求服务端允许当前来源的跨域请求。远程接口必须使用 HTTPS。本机 `http://localhost` 和 `http://127.0.0.1` 可用，访问权限由浏览器决定。
- 建议用单独、有限额的 Key。密钥只进入本页运行内存，刷新即清除。请勿在不受信任的设备、浏览器扩展或网关上输入密钥。测试连接也可能计费。
- 默认的「原句速读」在浏览器按关键词抽取和分组，不收费。对于隐含观点、讽刺和复杂论证，建议使用模型并逐一核对。模型分析通常先提取立场，再做一次语义复核。长文会分段，调用次数和费用相应增加。

## 阅读边界与隐私

- 每条依据保留原文句子、段落号和位置。段落按导入后的正文计算，长段可能被切分。匹配不到出处的模型观点会被省略，原文中找不到另一方时不会要求模型凑出正反方。作者直接写出的结论可能优先显示原句。信息型材料展示要点和核实问题。
- 文章只代表文中的声音。仅凭一条帖子无法还原评论区或全网舆论。模型复核也会犯错，能在文中定位不等于事实已查证。
- 粘贴和文件解析在浏览器完成。选择远程模型生成时，正文和生成的概括会发送给你填写的服务商，处理方式以该服务商为准。你自己写的思考不进入模型请求。
- 「允许使用公开链接解析服务」默认开启。X 帖子编号可能发送给 [FxEmbed](https://github.com/FixTweet/FxEmbed)，必要时调用 X 公开嵌入接口。公众号和普通网页可能由 [Defuddle](https://defuddle.md/) 提取正文，普通网页还可能使用 [Jina Reader](https://jina.ai/reader/)。解析服务收不到模型 Key。若链接有私密参数或内容敏感，请直接导入文件、粘贴文字，使用原句速读或本机模型。
- 默认只在本页保留阅读记录。主动开启浏览器保存后，最近 20 篇文章及笔记会写入当前浏览器的 IndexedDB，没有加密或跨设备同步。关闭开关不会删除存量记录，可在阅读记录里清空。若浏览器处在共享环境，请勿开启持久保存。
- 单个文件上限 14 MB，正文最多 8 万字、4200 段，浏览器 PDF 解析最多 160 页。扫描件需先做文字识别。受登录、反爬和跨域限制，公开链接也可能无法读取。页面不会尝试绕过验证码或付费墙。

## 本地运行

静态站已构建到 `docs/`，普通用户无需配置构建环境。在仓库根目录使用 Node.js 22.13+ 或 24。

```sh
npm ci --ignore-scripts
npm test
npm run build
npm start
```

浏览器打开 [http://127.0.0.1:47832/](http://127.0.0.1:47832/)。GitHub Pages 直接发布 main 分支的 `/docs` 目录。所有脚本、图片、字体映射和 PDF Worker 都使用相对路径。第三方网页组件的许可见 [NOTICES](docs/NOTICES.txt)。

### 选用 Apple Silicon 本机模型

在 Apple Silicon Mac 上安装 [uv](https://docs.astral.sh/uv/) 或 Python 3.13，双击 `启动观点地图.command`，或执行以下命令。

```sh
zsh ./启动观点地图.command
```

启动器在当前目录准备独立的 Python 环境，首次下载约 2.3 GB 的 [Qwen3 4B Instruct 2507 4bit](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit) 前会询问。下载器固定模型版本并核验文件大小和校验值。模型权重不在仓库中。只使用网页版无需下载。

- 本机版只监听 [http://127.0.0.1:47831/](http://127.0.0.1:47831/)，可用 `MAP_PORT` 修改端口。按 Ctrl+C 停止。模型就绪后默认在这台 Mac 上推理。
- 本地服务会先尝试直接读取公开文章，链接获取需要网络。浏览器里的原句速读和已安装的本机模型可处理离线文档。
- `tools/model.py --check` 可检查安装状态。若使用系统级合成 DNS，启动器会检查地址是否属于本机代理的映射段。设置 `MAP_FAKE_DNS=0` 可关闭此兼容选项。

## 复测

```sh
# 本机服务的来源检查、正文解析和访问范围
.venv/bin/python -B -m unittest discover -s tests -p 'test_*.py'

# 浏览器回归。需先启动静态站并安装 Chrome
npm install --no-save --package-lock=false playwright
node tests/browser.mjs
```

浏览器测试使用隔离上下文，拦截全部模型请求并模拟返回值，不读取用户 Key。它验证三种协议、网关路径、立场与原文对应、拒绝错误输出、历史记录、导出和手机视图。真实服务的额度与权限需在设置中单独验证。
