# X Readwise · 读懂这条

一个面向中文读者的 Chrome / Edge 扩展原型。它会在 X 帖子正文下方加入“读懂这条”按钮，点击后通过 DeepSeek 或 Qwen API 给出简洁的三段式解释：

- 翻译；
- 可能想表达；
- 值得学习的单词。

它不会在后台批量读取帖子。只有你主动点击按钮后，当前帖子正文、作者显示信息和帖子链接才会发送给当前选择的 API 服务。在帖子详情页解析评论时，如果原帖仍在当前页面中，原帖也会作为理解上下文。选择 Qwen 时，评论和原帖中的可见配图会一并参与分析。

## 立即试用

1. 打开 `chrome://extensions`（Edge 使用 `edge://extensions`）。
2. 开启右上角的“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择本项目目录。
5. 点击浏览器工具栏中的扩展图标，再打开“API 与提示词设置”。
6. 选择 DeepSeek 或 Qwen，并填写对应的 API Key。
7. 打开或刷新 `https://x.com`。

DeepSeek 默认配置：

- API 基础地址：`https://api.deepseek.com`
- 接口：`POST /chat/completions`
- 模型：`deepseek-v4-flash`
- 思考模式：关闭，优先降低日常阅读的响应时间

DeepSeek 已在 2026 年 7 月停止旧模型名 `deepseek-chat` 和 `deepseek-reasoner`。当前可使用 `deepseek-v4-flash`，需要更强分析能力时可在设置中改为 `deepseek-v4-pro`。接口字段以 [DeepSeek Chat Completion 文档](https://api-docs.deepseek.com/api/create-chat-completion) 和 [模型说明](https://api-docs.deepseek.com/quick_start/pricing) 为准。

Qwen 默认配置：

- API 基础地址：`https://dashscope.aliyuncs.com/compatible-mode/v1`
- 接口：`POST /chat/completions`
- 模型：`qwen3-vl-flash`
- 图片输入：扩展先下载 X 配图并转换为 Base64 Data URL，再通过 OpenAI-compatible `image_url` 发送

可以在[阿里云百炼](https://bailian.console.aliyun.com/)创建 Qwen API Key。百炼目前建议使用控制台显示的业务空间专属 API Host；设置页允许直接替换默认公共地址。调用方式参考[千问视觉模型 OpenAI 兼容接口](https://help.aliyun.com/zh/model-studio/qwen-vl-compatible-with-openai)。

## 使用方式

- 点击帖子下方的“读懂这条”，解释会在原文下方展开。
- 点击浏览器工具栏中的扩展图标，可直接切换 DeepSeek/Qwen 和常用模型；自定义模型名仍可在完整设置页填写。
- 在帖子详情页点击评论下方的按钮时，扩展会尽量结合页面中可见的原帖理解评论。
- 选择 Qwen 时，会识别评论和可见原帖中的配图，单次最多发送 6 张；DeepSeek 模式仍为纯文本。
- 某张配图下载失败时，其余图片和文字仍会继续解析；若 Qwen 拒绝多模态文件，请求会自动退回纯文字再试一次。
- 如果先选中帖子中的一部分文字，再点击按钮，扩展会只解析选中内容。
- 同一段内容在当前页面内会缓存，反复展开不会重复产生 API 请求。
- 解释卡片支持复制、收起和失败后重试。
- 弹窗中的开关可临时暂停扩展。

## 调整输出框架

在设置页中可以直接修改提示词模板。支持两个变量：

- `{{language}}`：替换为设置的输出语言；
- `{{depth}}`：替换为设置的解释深度。

帖子正文不会直接插入 Developer instructions，而是作为单独的用户文本发送。这样可以降低帖子正文伪装成指令、改变模型行为的风险。

默认提示词只输出“翻译 / 可能想表达 / 值得学习的单词”三个部分，并将一般输出控制在约 350 个中文字以内。一个更短的自定义模板可以写成：

```text
你是面向中文读者的英文阅读助手。
输出语言：{{language}}
解释深度：{{depth}}

只输出三个标题：翻译、可能想表达、值得学习的单词。
前两部分各不超过两句话，单词最多三个，不要写开场白或总结。
```

## 隐私与密钥

- DeepSeek 和 Qwen 的 API Key 分别保存在 `chrome.storage.local`，切换服务商不会清除另一枚密钥；密钥不会写进源码，也不会同步到其他浏览器。
- X 页面中的脚本无法直接读取 API Key；请求由 Manifest V3 后台 Service Worker 发出。
- 本机能够管理浏览器扩展的用户仍可以检查扩展存储，因此这是适合个人使用的密钥方案，不适合直接公开分发。
- 如果要发布到 Chrome Web Store，建议增加自己的后端代理：浏览器只拿短期用户令牌，由后端保管服务商密钥、限流并记录成本。
- 帖子内容会被发送给你配置的 API 服务。不要解析含有不希望交给第三方处理的私人信息。
- Qwen 视觉模式会由扩展临时读取 X 图片并转换为 Base64，再把图片内容发送给阿里云百炼；图片不会写入本地项目或扩展存储。

## 项目结构

```text
manifest.json       Manifest V3 配置
background.js       服务商路由、DeepSeek/Qwen 请求和错误处理
content.js          X 页面扫描、按钮注入、原帖与图片提取
content.css         X 页面内的隔离样式
popup.*             工具栏快捷开关
options.*           API、模型、语言、深度和提示词设置
tokens.css          共用设计变量
```

项目没有构建步骤和第三方运行时依赖。修改文件后，在扩展管理页点击“重新加载”即可。

## 已知限制

- X 的 DOM 结构不是稳定公开 API。若 X 修改 `data-testid="tweet"` 或 `data-testid="tweetText"`，需要同步更新 `content.js` 中的选择器。
- 评论解析只会结合当前帖子详情页中已经加载、能够识别的原帖，不会请求或补齐整条讨论串。若原帖不在页面中，模型只会收到被点击的评论。
- 图片识别依赖 X 当前的媒体 DOM 和 `pbs.twimg.com` 地址；受保护帖子、已失效链接、超过大小限制或 X 改版可能导致图片被跳过，此时会继续进行纯文字解析。
- 当前仍只给带文字正文的帖子注入按钮；纯图片、没有任何正文的评论暂不显示“读懂这条”。
- 模型可能对新闻背景做出错误推断；默认提示词要求它标注不确定性，但不能代替事实核查。
- 自定义接口必须兼容 OpenAI Chat Completions 的 JSON 结构；视觉接口还需支持 `image_url` 内容块。

## 调试

扩展管理页中：

- 点击 Service Worker 的“检查视图”查看 API 错误；
- 在 X 页面打开 DevTools 查看内容脚本；
- 设置页的“测试连接”会发送一条很短的英文样例，验证密钥、模型和余额。

常见错误：

- `401`：API Key 无效或已过期；
- `402`：当前服务商账户余额不足；
- `404`：模型名或接口地址不正确；
- `429`：请求频率过高。
