const LEGACY_DEFAULT_PROMPT = `你是一位面向中文读者的英文阅读教练。你的目标不是逐句直译，而是帮助英语能力中等的读者真正读懂一条 X 帖子。

输出语言：{{language}}
解释深度：{{depth}}

请使用 Markdown，并严格按以下结构回答：

## 一句话说明
用自然、口语化的语言概括作者在说什么。

## 他真正想表达什么
解释主张、言外之意、情绪、立场，以及可能存在的讽刺、双关或暗示。

## 文化与新闻语境
只补充理解这段话确实需要的文化、政治、历史、网络梗或人物背景。无法确认时明确说“这里可能指……”。

## 关键词与表达
列出最多 6 个最值得掌握的词或短语。格式为：
- **原词或短语** — 在这里的含义；语气或常见用法

## 更自然的中文转述
给出一版保留原意和语气的中文表达，不要逐词翻译。

避免复述同一内容。原文很简单时就简短回答；没有文化背景时明确写“这里没有理解所必需的特殊文化背景”。`;

const DEFAULT_PROMPT = `你是一位面向中文读者的英文阅读助手。请用{{language}}回答，解释深度为：{{depth}}。

只使用提供的帖子内容与原帖上下文，不要虚构背景。若目标内容是评论，原帖只用于帮助理解评论，不要另外长篇分析原帖。

请严格只输出以下三段：

## 翻译
用自然、简洁的中文翻译目标内容，保留原本语气。最多 3 句话。

## 可能想表达
用 1—3 句话说明作者的意图、态度或言外之意。仅在确有必要时补充文化语境、梗、讽刺或上下文；不确定时明确写“可能”。

## 值得学习的单词
挑选最多 4 个真正值得学习的英文单词或短语，格式为：
- **word / phrase**：在这句话里的中文含义；一句简短用法说明
没有值得特别学习的表达时写“无”。

不要写开场白、总结或额外栏目，不要重复同一信息。除非原文很长，全文尽量控制在 350 个中文字以内。`;

const DEFAULTS = {
  enabled: true,
  provider: "deepseek",
  apiKey: "",
  apiBase: "https://api.deepseek.com",
  model: "deepseek-v4-flash",
  qwenApiKey: "",
  qwenApiBase: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  qwenModel: "qwen3-vl-flash",
  language: "简体中文",
  depth: "均衡：解释含义、语气和必要背景",
  maxOutputTokens: 700,
  promptTemplate: DEFAULT_PROMPT,
  promptVersion: 2
};

const form = document.querySelector("#settings-form");
const providerInput = document.querySelector("#provider");
const apiKeyInput = document.querySelector("#api-key");
const apiBaseInput = document.querySelector("#api-base");
const modelInput = document.querySelector("#model");
const qwenApiKeyInput = document.querySelector("#qwen-api-key");
const qwenApiBaseInput = document.querySelector("#qwen-api-base");
const qwenModelInput = document.querySelector("#qwen-model");
const languageInput = document.querySelector("#language");
const depthInput = document.querySelector("#depth");
const maxTokensInput = document.querySelector("#max-output-tokens");
const promptInput = document.querySelector("#prompt-template");
const toggleKeyButton = document.querySelector("#toggle-key");
const toggleQwenKeyButton = document.querySelector("#toggle-qwen-key");
const resetPromptButton = document.querySelector("#reset-prompt");
const testButton = document.querySelector("#test-api");
const saveButton = document.querySelector("#save-settings");
const saveStatus = document.querySelector("#save-status");
const providerConsoleLink = document.querySelector("#provider-console-link");
const providerPanels = [...document.querySelectorAll("[data-provider-panel]")];

initialize();

async function initialize() {
  const stored = globalThis.chrome?.storage?.local
    ? await chrome.storage.local.get(Object.keys(DEFAULTS))
    : {};
  const updates = migrateStoredSettings(stored);
  if (globalThis.chrome?.storage?.local && Object.keys(updates).length) {
    await chrome.storage.local.set(updates);
  }
  const settings = { ...DEFAULTS, ...stored, ...updates };
  populateForm(settings);
}

function populateForm(settings) {
  providerInput.value = settings.provider;
  apiKeyInput.value = settings.apiKey;
  apiBaseInput.value = settings.apiBase;
  modelInput.value = settings.model;
  qwenApiKeyInput.value = settings.qwenApiKey;
  qwenApiBaseInput.value = settings.qwenApiBase;
  qwenModelInput.value = settings.qwenModel;
  languageInput.value = settings.language;
  depthInput.value = settings.depth;
  maxTokensInput.value = settings.maxOutputTokens;
  promptInput.value = settings.promptTemplate;
  syncProviderUI();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setButtonState(saveButton, "loading", "正在保存");

  try {
    assertExtensionContext();
    const settings = readForm();
    validateSettings(settings);
    await ensureApiPermission(activeProvider(settings));
    await chrome.storage.local.set(settings);
    renderStatus(
      `已保存并切换为 ${providerLabel(settings.provider)}。已打开的 X 页面会直接使用新配置。`,
      "success"
    );
    setButtonState(saveButton, "success", "已保存");
  } catch (error) {
    showValidationError(error);
    setButtonState(saveButton, "error", "保存失败");
  }
});

testButton.addEventListener("click", async () => {
  setButtonState(testButton, "loading", "正在测试");
  const providerPanel = currentProviderPanel();
  if (providerPanel) providerPanel.dataset.state = "loading";
  renderStatus(`正在测试 ${providerLabel(providerInput.value)}。`, "");

  try {
    assertExtensionContext();
    const settings = readForm();
    validateSettings(settings);
    await ensureApiPermission(activeProvider(settings));
    await chrome.storage.local.set(settings);

    const response = await chrome.runtime.sendMessage({ type: "xrp:test-connection" });
    if (!response?.ok) {
      throw new Error(response?.error?.message || "连接测试失败。");
    }

    renderStatus(
      `${response.result.provider || providerLabel(settings.provider)} 连接成功，模型返回：${response.result.model}`,
      "success"
    );
    if (providerPanel) providerPanel.dataset.state = "success";
    setButtonState(testButton, "success", "连接正常");
  } catch (error) {
    renderStatus(error.message || "连接测试失败。", "error");
    if (providerPanel) providerPanel.dataset.state = "error";
    setButtonState(testButton, "error", "测试失败");
  } finally {
    window.setTimeout(() => {
      if (providerPanel) delete providerPanel.dataset.state;
    }, 2500);
  }
});

resetPromptButton.addEventListener("click", () => {
  promptInput.value = DEFAULT_PROMPT;
  promptInput.focus();
  renderStatus("已恢复默认提示词，点击“保存设置”后生效。", "");
});

bindKeyToggle(toggleKeyButton, apiKeyInput, "DeepSeek");
bindKeyToggle(toggleQwenKeyButton, qwenApiKeyInput, "Qwen");

providerInput.addEventListener("change", () => {
  syncProviderUI();
  renderStatus(`已切换为 ${providerLabel(providerInput.value)}，保存后生效。`, "");
});

for (const input of form.querySelectorAll("input, select, textarea")) {
  input.addEventListener("input", () => {
    clearFieldError(input);
    renderStatus("本次修改尚未保存。", "");
  });
}

function readForm() {
  return {
    provider: providerInput.value,
    apiKey: apiKeyInput.value.trim(),
    apiBase: apiBaseInput.value.trim().replace(/\/+$/, ""),
    model: modelInput.value.trim(),
    qwenApiKey: qwenApiKeyInput.value.trim(),
    qwenApiBase: qwenApiBaseInput.value.trim().replace(/\/+$/, ""),
    qwenModel: qwenModelInput.value.trim(),
    language: languageInput.value,
    depth: depthInput.value,
    maxOutputTokens: Number(maxTokensInput.value),
    promptTemplate: promptInput.value.trim(),
    promptVersion: DEFAULTS.promptVersion
  };
}

function migrateStoredSettings(stored) {
  if (stored.promptVersion === DEFAULTS.promptVersion) return {};

  const updates = { promptVersion: DEFAULTS.promptVersion };
  if (!stored.promptTemplate || stored.promptTemplate === LEGACY_DEFAULT_PROMPT) {
    updates.promptTemplate = DEFAULT_PROMPT;
    if (typeof stored.maxOutputTokens === "undefined" || stored.maxOutputTokens === 1400) {
      updates.maxOutputTokens = DEFAULTS.maxOutputTokens;
    }
  }
  return updates;
}

function validateSettings(settings) {
  clearAllErrors();
  const provider = activeProvider(settings);

  if (!provider.apiKey) {
    throw validationError(provider.apiKeyInput, `请填写 ${provider.label} API Key。`);
  }

  let url;
  try {
    url = new URL(provider.apiBase);
  } catch {
    throw validationError(provider.apiBaseInput, "API 地址格式无效，请填写完整的 http(s) 地址。");
  }

  if (!["https:", "http:"].includes(url.protocol)) {
    throw validationError(provider.apiBaseInput, "API 地址只支持 http 或 https。");
  }

  if (url.protocol === "http:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw validationError(provider.apiBaseInput, "非本地 API 必须使用 https。");
  }

  if (!provider.model) {
    throw validationError(provider.modelInput, "请填写模型名称。");
  }

  if (!Number.isFinite(settings.maxOutputTokens) || settings.maxOutputTokens < 300 || settings.maxOutputTokens > 4000) {
    throw validationError(maxTokensInput, "输出 tokens 必须在 300–4000 之间。");
  }

  if (!settings.promptTemplate) {
    throw validationError(promptInput, "提示词模板不能为空。");
  }
}

async function ensureApiPermission(provider) {
  const url = new URL(provider.apiBase);
  const builtInOrigins = [
    "https://api.deepseek.com",
    "https://dashscope.aliyuncs.com"
  ];
  if (builtInOrigins.includes(url.origin)) return;

  const originPattern = `${url.origin}/*`;
  const alreadyGranted = await chrome.permissions.contains({ origins: [originPattern] });
  if (alreadyGranted) return;

  const granted = await chrome.permissions.request({ origins: [originPattern] });
  if (!granted) {
    throw validationError(provider.apiBaseInput, `没有获得访问 ${url.origin} 的权限，无法调用该接口。`);
  }
}

function activeProvider(settings) {
  if (settings.provider === "qwen") {
    return {
      id: "qwen",
      label: "Qwen",
      apiKey: settings.qwenApiKey,
      apiBase: settings.qwenApiBase,
      model: settings.qwenModel,
      apiKeyInput: qwenApiKeyInput,
      apiBaseInput: qwenApiBaseInput,
      modelInput: qwenModelInput
    };
  }

  return {
    id: "deepseek",
    label: "DeepSeek",
    apiKey: settings.apiKey,
    apiBase: settings.apiBase,
    model: settings.model,
    apiKeyInput,
    apiBaseInput,
    modelInput
  };
}

function syncProviderUI() {
  const provider = providerInput.value === "qwen" ? "qwen" : "deepseek";
  for (const panel of providerPanels) {
    panel.hidden = panel.dataset.providerPanel !== provider;
  }

  if (provider === "qwen") {
    providerConsoleLink.href = "https://bailian.console.aliyun.com/";
    providerConsoleLink.textContent = "打开阿里云百炼";
  } else {
    providerConsoleLink.href = "https://platform.deepseek.com/";
    providerConsoleLink.textContent = "打开 DeepSeek 开放平台";
  }
}

function currentProviderPanel() {
  return providerPanels.find((panel) => !panel.hidden) || null;
}

function providerLabel(provider) {
  return provider === "qwen" ? "Qwen" : "DeepSeek";
}

function bindKeyToggle(button, input, label) {
  button.addEventListener("click", () => {
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    button.textContent = reveal ? "隐藏" : "显示";
    button.setAttribute("aria-label", `${reveal ? "隐藏" : "显示"} ${label} API Key`);
    input.focus({ preventScroll: true });
  });
}

function assertExtensionContext() {
  if (!globalThis.chrome?.storage?.local) {
    throw new Error("当前是静态预览。请将项目加载为浏览器扩展后保存或测试连接。");
  }
}

function validationError(input, message) {
  const error = new Error(message);
  error.input = input;
  return error;
}

function showValidationError(error) {
  const input = error.input;
  if (input) {
    input.setAttribute("aria-invalid", "true");
    const helper = input.closest(".field")?.querySelector(".helper");
    if (helper) {
      if (!helper.dataset.originalText) helper.dataset.originalText = helper.textContent;
      helper.textContent = error.message;
      helper.dataset.state = "error";
    }
    input.focus();
  }
  renderStatus(error.message || "设置未保存，请检查表单。", "error");
}

function clearFieldError(input) {
  input.removeAttribute("aria-invalid");
  const helper = input.closest(".field")?.querySelector(".helper");
  if (helper?.dataset.originalText) {
    helper.textContent = helper.dataset.originalText;
    delete helper.dataset.originalText;
  }
  if (helper) delete helper.dataset.state;
}

function clearAllErrors() {
  form.querySelectorAll('[aria-invalid="true"]').forEach(clearFieldError);
}

function renderStatus(message, state) {
  saveStatus.textContent = message;
  if (state) {
    saveStatus.dataset.state = state;
  } else {
    delete saveStatus.dataset.state;
  }
}

function setButtonState(button, state, label) {
  button.dataset.state = state;
  button.disabled = state === "loading";
  button.setAttribute("aria-busy", state === "loading" ? "true" : "false");
  button.textContent = label;

  if (state !== "loading") {
    window.setTimeout(() => {
      delete button.dataset.state;
      button.disabled = false;
      button.textContent = button === testButton ? "测试连接" : "保存设置";
    }, 2500);
  }
}
