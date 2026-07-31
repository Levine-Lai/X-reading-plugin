const enabledInput = document.querySelector("#enabled");
const openOptionsButton = document.querySelector("#open-options");
const status = document.querySelector(".status");
const statusTitle = document.querySelector("#status-title");
const statusCopy = document.querySelector("#status-copy");
const quickModel = document.querySelector(".quick-model");
const modelInput = document.querySelector("#quick-model");
const modelFeedback = document.querySelector("#model-feedback");
const applyModelButton = document.querySelector("#apply-model");
const providerButtons = [...document.querySelectorAll("[data-provider]")];
const SETTING_KEYS = [
  "enabled",
  "provider",
  "apiKey",
  "qwenApiKey",
  "model",
  "qwenModel"
];
const MODEL_PRESETS = {
  deepseek: ["deepseek-v4-flash", "deepseek-v4-pro"],
  qwen: ["qwen3-vl-flash", "qwen3-vl-plus", "qwen-vl-max", "qwen-vl-plus"]
};
let currentSettings = null;
let pendingProvider = "deepseek";
let stateTimer = 0;

initialize();

async function initialize() {
  if (!globalThis.chrome?.storage?.local) {
    renderAll({
      enabled: true,
      provider: "deepseek",
      apiKey: "",
      qwenApiKey: "",
      model: "deepseek-v4-flash",
      qwenModel: "qwen3-vl-flash"
    });
    return;
  }

  renderAll(await readSettings());
}

enabledInput.addEventListener("change", async () => {
  if (!globalThis.chrome?.storage?.local) return;
  enabledInput.disabled = true;
  await chrome.storage.local.set({ enabled: enabledInput.checked });
  renderAll(await readSettings());
  enabledInput.disabled = false;
});

for (const button of providerButtons) {
  button.addEventListener("click", () => {
    pendingProvider = normalizeProvider(button.dataset.provider);
    renderProviderButtons();
    renderModelOptions(modelForProvider(currentSettings, pendingProvider));
    setQuickState("", "选择模型后点击“应用”。");
  });
}

modelInput.addEventListener("change", () => {
  modelInput.removeAttribute("aria-invalid");
  setQuickState("", "点击“应用”后，下一次解析会使用这个模型。");
});

applyModelButton.addEventListener("click", async () => {
  if (!globalThis.chrome?.storage?.local) {
    setQuickState("error", "请在已加载的扩展弹窗中切换模型。");
    return;
  }

  const model = String(modelInput.value || "").trim();
  if (!model) {
    modelInput.setAttribute("aria-invalid", "true");
    setQuickState("error", "请选择一个模型。");
    modelInput.focus();
    return;
  }

  setQuickControlsDisabled(true);
  setQuickState("loading", `正在切换到 ${providerLabel(pendingProvider)}…`);

  try {
    const modelKey = pendingProvider === "qwen" ? "qwenModel" : "model";
    await chrome.storage.local.set({
      provider: pendingProvider,
      [modelKey]: model
    });
    const settings = await readSettings();
    renderAll(settings);
    const apiKey = pendingProvider === "qwen" ? settings.qwenApiKey : settings.apiKey;
    setQuickState(
      "success",
      apiKey
        ? `已切换为 ${providerLabel(pendingProvider)} · ${model}`
        : `已切换；使用前请在完整设置中填写 ${providerLabel(pendingProvider)} API Key。`
    );
  } catch {
    setQuickState("error", "模型切换失败，请重新打开弹窗后再试。");
  } finally {
    setQuickControlsDisabled(false);
  }
});

if (globalThis.chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !SETTING_KEYS.some((key) => changes[key])) return;
    void refreshStatus();
  });
}

openOptionsButton.addEventListener("click", () => {
  if (globalThis.chrome?.runtime?.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  }
});

function renderStatus(settings) {
  if (settings.enabled === false) {
    status.dataset.state = "";
    statusTitle.textContent = "扩展已暂停";
    statusCopy.textContent = "模型设置仍可修改；重新启用后生效。";
    return;
  }

  const isQwen = settings.provider === "qwen";
  const provider = isQwen ? "Qwen" : "DeepSeek";
  const apiKey = isQwen ? settings.qwenApiKey : settings.apiKey;
  const model = isQwen ? settings.qwenModel : settings.model;

  if (!apiKey) {
    status.dataset.state = "error";
    statusTitle.textContent = `还差 ${provider} API Key`;
    statusCopy.textContent = `当前模型：${model || "未指定"}。请到完整设置填写密钥。`;
    return;
  }

  status.dataset.state = "success";
  statusTitle.textContent = `${provider} 可以使用`;
  statusCopy.textContent = `当前模型：${model || "未指定"}`;
}

function renderAll(settings) {
  currentSettings = settings;
  enabledInput.checked = settings.enabled !== false;
  renderStatus(settings);
  pendingProvider = normalizeProvider(settings.provider);
  renderProviderButtons();
  renderModelOptions(modelForProvider(settings, pendingProvider));
}

function renderProviderButtons() {
  for (const button of providerButtons) {
    button.setAttribute(
      "aria-pressed",
      normalizeProvider(button.dataset.provider) === pendingProvider ? "true" : "false"
    );
  }
}

function renderModelOptions(currentModel) {
  const options = [...new Set([
    String(currentModel || "").trim(),
    ...MODEL_PRESETS[pendingProvider]
  ].filter(Boolean))];
  modelInput.replaceChildren(...options.map((model) => {
    const option = document.createElement("option");
    option.value = model;
    option.textContent = model;
    return option;
  }));
  modelInput.value = String(currentModel || options[0] || "");
  modelInput.removeAttribute("aria-invalid");
}

function modelForProvider(settings, provider) {
  if (!settings) return MODEL_PRESETS[provider][0];
  return provider === "qwen"
    ? settings.qwenModel || MODEL_PRESETS.qwen[0]
    : settings.model || MODEL_PRESETS.deepseek[0];
}

function normalizeProvider(provider) {
  return provider === "qwen" ? "qwen" : "deepseek";
}

function providerLabel(provider) {
  return provider === "qwen" ? "Qwen" : "DeepSeek";
}

function setQuickControlsDisabled(disabled) {
  modelInput.disabled = disabled;
  applyModelButton.disabled = disabled;
  for (const button of providerButtons) button.disabled = disabled;
}

function setQuickState(state, message) {
  window.clearTimeout(stateTimer);
  quickModel.dataset.state = state;
  applyModelButton.dataset.state = state;
  applyModelButton.querySelector("span").textContent = state === "loading" ? "切换中" : "应用";
  modelFeedback.textContent = message;

  if (state === "success") {
    stateTimer = window.setTimeout(() => {
      quickModel.dataset.state = "";
      applyModelButton.dataset.state = "";
    }, 2500);
  }
}

function readSettings() {
  return chrome.storage.local.get(SETTING_KEYS);
}

async function refreshStatus() {
  renderAll(await readSettings());
}
