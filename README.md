# 观点地图

**[打开网页版](https://kayshen-x.github.io/opinion-map/)**

读一篇文章，看看争议在哪里、谁持什么立场、理由出自哪一句。选完立场，轮到你回答两个问题。为什么这么想？什么证据会让你改变判断？

![观点地图分享图](web/art/share.jpg)

## 先试一篇

1. 首页可预览一篇虚构的校园短文和两条读者留言。点「学生跳过了思考过程」，再点引文，页面会定位到任课教师的评论。
2. **导入自己的文章前须先连接 AI。** 网页版请在右上角「连接 AI」填写模型配置，点击「连接并保存」。从「导入文章」直接进入时，连接成功会接着打开导入窗口。Mac 本机版检测到已安装的模型后可直接使用。
3. 输入微信公众号、X 帖子、X 长文或普通网页链接。也可直接粘贴全文、拖入 Markdown、TXT、HTML、DOCX 或带文字层的 PDF。
4. 在预览的「正文」和「评论区」之间切换，核对、勾选或补充评论。确认后点「生成观点地图」。引号表示正文依据，对话气泡表示评论依据。手机上会显示评论编号。
5. 选立场，写下理由，再回答什么条件会改变判断。PNG 只导出地图，Markdown 包含引文、出处、自己的选择与思考记录。分享前请检查评论里的个人信息和引用范围。

[校园讨论](examples/校刊辩论-大学课堂.md)由人工整理成示例图，打开页面不会自动调用模型。[四天工作制](examples/四天工作制.md)可以在连接模型后作为试读材料。两份内容均为虚构演示。旧版本存在浏览器里的阅读记录仍可查阅，重新分析需要 AI。

## 怎么读评论

- X 链接优先使用 [FxEmbed 的公开会话接口](https://github.com/FxEmbed/FxEmbed/blob/main/docs/specs/fxtwitter-openapi.json)。按父帖编号核对直接回复和楼中楼，并剔除重复或无关项。页面返回下一页时可以继续读取。列表只代表本次取得的样本，回复总数不等于能读取的文字条数。
- 公众号和普通网页会尝试识别返回内容中可见的留言、评论标记与结构化数据。自动解析受限于源站和读取服务。如果页面需要登录、验证或动态加载留言，可能只有正文。页面会提示“未读到公开留言”，不会把它当作无人评论。
- 可以从文章页面复制留言，或将带有评论的 HTML、JSON、TXT、Markdown 拖进确认预览。纯文字支持每行一条，如「读者甲：希望先试行」。文章文件可在末尾加一行「## 评论区」，其下按行列出评论。请只导入自己有权处理的内容。
- 默认勾选已读到的评论，每次最多 100 条。取消勾选的内容不会输入模型。正文和所选评论合计最多 8 万字。贴图、纯链接和被折叠的讨论可能不在样本中。
- 论证地图只呈现有直接依据的主张、理由和条件。全部选中内容可在图上方的「评论」中查看和搜索。部分评论可能与主题无关，或只有表情、提问和寒暄，不一定会被引用。不要据此推断全体读者的支持比例。

## 使用自己的 API Key

在右上角「连接 AI」或「设置」里选择「自配 API Key」，核对服务商、协议、地址、模型 ID 和密钥。新配置首次保存时会发送一次简短测试消息，可能产生少量费用。手动测试已成功且配置未变时，不会重复发送这次测试。切换接口域名后，需要重新输入密钥。

| 接口协议 | 示例地址 | 认证 |
| --- | --- | --- |
| [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) | `https://api.anthropic.com/v1/messages` | `x-api-key` 和 `anthropic-version` |
| [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `https://api.openai.com/v1/chat/completions` | Bearer |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) | `https://api.openai.com/v1/responses` | Bearer |

- 支持完整端点、含版本的 Base URL 和自定义兼容网关。选择协议时自动替换路径末尾的 `/chat/completions`、`/responses` 或 `/messages`。服务端须实现你选的协议，模型 ID 以自己的账号为准。另有[DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/)和通义千问预设。
- 浏览器直连所选地址，要求服务端允许当前来源的跨域请求。远程接口必须使用 HTTPS。本机 `http://localhost` 和 `http://127.0.0.1` 可用，访问权限由浏览器决定。
- 建议用单独、有限额的 Key。密钥只进入本页运行内存，刷新即清除。请勿在不受信任的设备、浏览器扩展或网关上输入密钥。测试连接也可能计费。
- 所有新地图都需要模型参与。连接失败会保留配置窗口，分析失败会显示原因。通常先提取论点再复核引文，长文会分段，调用次数和费用相应增加。

## 阅读边界与隐私

- 每条依据保留原文句子、段落号和位置。段落按导入后的正文计算，长段可能被切分。匹配不到出处的模型观点会被省略，原文中找不到另一方时不会要求模型凑出正反方。作者直接写出的结论可能优先显示原句。信息型材料展示要点和核实问题。
- 模型识别与复核都可能有误。能定位原句不代表概括一定正确，也不代表原文事实已经独立查证。
- 文件在浏览器内解析。选用远程模型后，确认生成会把文章标题、正文、所选评论的文字和相关概括发给所选模型。单独提取的评论昵称和回复链接用发言人编号替代，原文里本身含有的名字、链接仍可能被发送。用户手写的思考不会进入模型请求。
- 「允许使用公开链接解析服务」默认开启。X 帖子编号可能发送给 [FxEmbed](https://github.com/FixTweet/FxEmbed)，必要时调用 X 公开嵌入接口。公众号和普通网页可能由 [Defuddle](https://defuddle.md/) 提取正文，普通网页还可能使用 [Jina Reader](https://jina.ai/reader/)。解析服务收不到模型 Key。若链接有私密参数或内容敏感，请直接导入文件、粘贴文字，使用本机模型。
- 默认只在本页保留阅读记录。主动开启浏览器保存后，最近 20 篇文章及笔记会写入当前浏览器的 IndexedDB，没有加密或跨设备同步。关闭开关不会删除存量记录，可在阅读记录里清空。若浏览器处在共享环境，请勿开启持久保存。
- 单个文件上限 14 MB，正文最多 4200 段，正文和评论合计不超过 8 万字，浏览器 PDF 解析最多 160 页。扫描件需先做文字识别。受登录、反爬和跨域限制，公开链接也可能无法读取。页面不会尝试绕过验证码或付费墙。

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
- 本地服务会先尝试直接读取公开文章，链接获取需要网络。已安装的本机模型可处理离线文档。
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
