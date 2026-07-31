(() => {
  const ARTICLE_SELECTOR = 'article[data-testid="tweet"]';
  const TEXT_SELECTOR = '[data-testid="tweetText"]';
  const ENHANCED_ATTR = "data-xrp-enhanced";
  const cache = new Map();
  let enabled = true;
  let activeProvider = "deepseek";
  let settingsRevision = 0;
  let scanScheduled = false;

  const observer = new MutationObserver(scheduleScan);

  initialize();

  async function initialize() {
    const stored = await chrome.storage.local.get(["enabled", "provider"]);
    enabled = stored.enabled !== false;
    activeProvider = normalizeProvider(stored.provider);

    if (enabled) {
      scan();
    }

    observer.observe(document.body, { childList: true, subtree: true });
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    const requestSettingKeys = [
      "provider",
      "apiBase",
      "model",
      "qwenApiBase",
      "qwenModel",
      "promptTemplate",
      "language",
      "depth",
      "maxOutputTokens"
    ];
    if (requestSettingKeys.some((key) => changes[key])) {
      cache.clear();
      settingsRevision += 1;
      invalidateRenderedResults();
    }

    if (changes.provider) {
      activeProvider = normalizeProvider(changes.provider.newValue);
    }

    if (changes.enabled) {
      enabled = changes.enabled.newValue !== false;

      if (enabled) {
        scan();
      } else {
        document.querySelectorAll(".xrp-root").forEach((node) => node.remove());
        document.querySelectorAll(`[${ENHANCED_ATTR}]`).forEach((node) => {
          node.removeAttribute(ENHANCED_ATTR);
        });
      }
    }
  });

  function scheduleScan() {
    if (!enabled || scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      scan();
    });
  }

  function scan() {
    if (!enabled) return;

    document.querySelectorAll(ARTICLE_SELECTOR).forEach((article) => {
      const textElement = findPrimaryTextElement(article);
      if (!textElement || textElement.hasAttribute(ENHANCED_ATTR)) return;
      enhanceText(textElement, article);
    });
  }

  function findPrimaryTextElement(article) {
    const candidates = [...article.querySelectorAll(TEXT_SELECTOR)];
    return candidates.find((element) => element.closest(ARTICLE_SELECTOR) === article) || null;
  }

  function enhanceText(textElement, article) {
    textElement.setAttribute(ENHANCED_ATTR, "true");

    const root = element("div", "xrp-root");
    const triggerRow = element("div", "xrp-trigger-row");
    const trigger = element("button", "xrp-trigger");
    trigger.type = "button";
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = `${sparkIcon()}<span>读懂这条</span>`;

    const panel = buildPanel();
    triggerRow.append(trigger);
    root.append(triggerRow, panel.container);
    textElement.insertAdjacentElement("afterend", root);

    trigger.addEventListener("click", () => handleAnalyze({
      article,
      textElement,
      trigger,
      panel
    }));
  }

  function buildPanel() {
    const container = element("section", "xrp-panel");
    container.hidden = true;
    container.setAttribute("aria-label", "帖子解释");

    const header = element("div", "xrp-panel__header");
    const identity = element("div", "xrp-panel__identity");
    const mark = element("span", "xrp-panel__mark");
    const title = element("span", "xrp-panel__title", "这条在说什么");
    identity.append(mark, title);

    const actions = element("div", "xrp-panel__actions");
    const copyButton = actionButton("复制", copyIcon());
    const collapseButton = actionButton("收起", collapseIcon());
    actions.append(copyButton, collapseButton);
    header.append(identity, actions);

    const body = element("div", "xrp-panel__body");
    body.setAttribute("aria-live", "polite");
    const meta = element("div", "xrp-panel__meta");
    meta.hidden = true;

    container.append(header, body, meta);

    copyButton.addEventListener("click", async () => {
      const content = body.dataset.rawContent || "";
      if (!content) return;

      try {
        await navigator.clipboard.writeText(content);
        const label = copyButton.querySelector("span");
        label.textContent = "已复制";
        copyButton.dataset.state = "success";
        window.setTimeout(() => {
          label.textContent = "复制";
          delete copyButton.dataset.state;
        }, 2500);
      } catch {
        copyButton.dataset.state = "error";
        copyButton.querySelector("span").textContent = "复制失败";
      }
    });

    collapseButton.addEventListener("click", () => {
      container.hidden = true;
      const trigger = container.parentElement?.querySelector(".xrp-trigger");
      trigger?.setAttribute("aria-expanded", "false");
      trigger?.focus();
    });

    return { container, body, meta };
  }

  async function handleAnalyze({ article, textElement, trigger, panel }) {
    const provider = await getCurrentProvider();

    if (
      !panel.container.hidden
      && panel.body.dataset.rawContent
      && panel.body.dataset.provider === provider
    ) {
      panel.container.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      return;
    }

    const selected = getSelectionInside(textElement);
    const text = selected || textElement.innerText.trim();
    const context = getArticleContext(article);
    const images = getArticleImages(article);
    const originalPost = getVisibleOriginalPost(article);
    const cacheKey = [
      provider,
      text,
      context.author,
      ...images.map((image) => image.url),
      originalPost?.text || "",
      originalPost?.author || "",
      ...(originalPost?.images || []).map((image) => image.url)
    ].join("\n");

    panel.container.hidden = false;
    trigger.setAttribute("aria-expanded", "true");

    if (cache.has(cacheKey)) {
      renderResponse(panel, cache.get(cacheKey));
      setTriggerState(trigger, "success", selected ? "已读懂选中内容" : "已读懂");
      return;
    }

    const imageCount = images.length + (originalPost?.images?.length || 0);
    setTriggerState(
      trigger,
      "loading",
      imageCount && provider === "qwen"
        ? "Qwen 正在结合图片"
        : selected
          ? `${providerLabel(provider)} 正在读选中内容`
          : `${providerLabel(provider)} 正在读`
    );
    renderLoading(panel);
    const requestRevision = settingsRevision;

    let response;
    try {
      response = await chrome.runtime.sendMessage({
        type: "xrp:analyze",
        payload: {
          text,
          author: context.author,
          url: context.url,
          lang: textElement.getAttribute("lang") || "",
          images,
          originalPost
        }
      });
    } catch {
      response = {
        ok: false,
        error: {
          code: "EXTENSION_CONTEXT",
          message: "扩展刚刚更新，刷新 X 页面后即可继续使用。"
        }
      };
    }

    if (!response?.ok) {
      renderError(panel, response?.error);
      setTriggerState(trigger, "error", "重试");
      return;
    }

    if (requestRevision !== settingsRevision) {
      return handleAnalyze({ article, textElement, trigger, panel });
    }

    cache.set(cacheKey, response.result);
    renderResponse(panel, response.result);
    setTriggerState(trigger, "success", selected ? "已读懂选中内容" : "已读懂");
  }

  function renderLoading(panel) {
    panel.body.dataset.state = "loading";
    delete panel.body.dataset.rawContent;
    delete panel.body.dataset.provider;
    panel.body.replaceChildren();

    const loading = element("div", "xrp-loading");
    loading.setAttribute("aria-label", "正在解析帖子");
    for (let index = 0; index < 3; index += 1) {
      loading.append(element("span", "xrp-loading__line"));
    }
    panel.body.append(loading);
    panel.meta.hidden = true;
  }

  function renderResponse(panel, result) {
    delete panel.body.dataset.state;
    panel.body.dataset.rawContent = result.content;
    panel.body.dataset.provider = normalizeProvider(result.provider);
    panel.body.replaceChildren(...renderMarkdown(result.content));

    const usage = result.usage?.total_tokens
      ? ` · ${Number(result.usage.total_tokens).toLocaleString()} tokens`
      : "";
    const provider = result.provider ? `${result.provider} · ` : "";
    const images = result.imageCount ? ` · ${result.imageCount} 张图` : "";
    const imageFallback = result.failedImageCount
      ? result.imageCount
        ? `（${result.failedImageCount} 张未读取）`
        : " · 配图读取失败，已用文字"
      : "";
    panel.meta.textContent = `${provider}${result.model || "model"}${images}${imageFallback}${usage}`;
    panel.meta.hidden = false;
  }

  function renderError(panel, error = {}) {
    delete panel.body.dataset.state;
    delete panel.body.dataset.rawContent;
    delete panel.body.dataset.provider;
    panel.body.replaceChildren();

    const wrapper = element("div", "xrp-error");
    wrapper.setAttribute("role", "alert");
    wrapper.append(
      element("strong", "", "这次没有读出来"),
      element("p", "", error.message || "解析失败，请稍后重试。")
    );

    if (error.code === "API_KEY_MISSING") {
      const settingsButton = actionButton("打开设置", settingsIcon());
      settingsButton.addEventListener("click", () => {
        chrome.runtime.openOptionsPage();
      });
      wrapper.append(settingsButton);
    }

    panel.body.append(wrapper);
    panel.meta.hidden = true;
  }

  async function getCurrentProvider() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "xrp:get-settings" });
      if (response?.ok) {
        activeProvider = normalizeProvider(response.settings?.provider);
      }
    } catch {
      // The storage listener and initial value remain a safe fallback.
    }
    return activeProvider;
  }

  function normalizeProvider(provider) {
    return String(provider || "").toLowerCase() === "qwen" ? "qwen" : "deepseek";
  }

  function providerLabel(provider) {
    return provider === "qwen" ? "Qwen" : "DeepSeek";
  }

  function invalidateRenderedResults() {
    document.querySelectorAll(".xrp-root").forEach((root) => {
      const trigger = root.querySelector(".xrp-trigger");
      const panel = root.querySelector(".xrp-panel");
      const body = root.querySelector(".xrp-panel__body");
      const meta = root.querySelector(".xrp-panel__meta");

      if (body) {
        delete body.dataset.state;
        delete body.dataset.rawContent;
        delete body.dataset.provider;
        body.replaceChildren();
      }
      if (meta) {
        meta.hidden = true;
        meta.textContent = "";
      }
      if (panel) panel.hidden = true;
      if (trigger) {
        trigger.disabled = false;
        trigger.removeAttribute("data-state");
        trigger.setAttribute("aria-busy", "false");
        trigger.setAttribute("aria-expanded", "false");
        const label = trigger.querySelector("span");
        if (label) label.textContent = "读懂这条";
      }
    });
  }

  function renderMarkdown(markdown) {
    const nodes = [];
    const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
    let list = null;
    let listType = "";

    const flushList = () => {
      if (list) nodes.push(list);
      list = null;
      listType = "";
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }

      const heading = line.match(/^#{1,3}\s+(.+)$/);
      if (heading) {
        flushList();
        const headingNode = element("h3");
        appendInlineMarkdown(headingNode, heading[1]);
        nodes.push(headingNode);
        continue;
      }

      const unordered = line.match(/^[-*]\s+(.+)$/);
      const ordered = line.match(/^\d+[.)]\s+(.+)$/);
      if (unordered || ordered) {
        const nextType = unordered ? "ul" : "ol";
        if (!list || listType !== nextType) {
          flushList();
          listType = nextType;
          list = element(nextType);
        }
        const item = element("li");
        appendInlineMarkdown(item, (unordered || ordered)[1]);
        list.append(item);
        continue;
      }

      flushList();
      const paragraph = element("p");
      appendInlineMarkdown(paragraph, line);
      nodes.push(paragraph);
    }

    flushList();
    return nodes.length ? nodes : [element("p", "", "模型没有返回可显示的内容。")];
  }

  function appendInlineMarkdown(parent, text) {
    const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith("**") && part.endsWith("**")) {
        parent.append(element("strong", "", part.slice(2, -2)));
      } else {
        parent.append(document.createTextNode(part));
      }
    }
  }

  function getSelectionInside(textElement) {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return "";
    const range = selection.getRangeAt(0);
    const ancestor = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
    if (!ancestor || !textElement.contains(ancestor)) return "";
    return selection.toString().trim();
  }

  function getArticleContext(article) {
    const author = article.querySelector('[data-testid="User-Name"]')?.innerText
      ?.split("\n")
      .slice(0, 3)
      .join(" ")
      .trim() || "Unknown";
    const timeLink = article.querySelector("time")?.closest("a");
    return {
      author,
      url: timeLink?.href || location.href,
      statusId: getStatusId(timeLink?.href || "")
    };
  }

  function getVisibleOriginalPost(article) {
    const pageStatusId = getStatusId(location.href);
    if (!pageStatusId) return null;

    const scope = document.querySelector("main") || document;
    const articles = [...scope.querySelectorAll(ARTICLE_SELECTOR)];
    const currentIndex = articles.indexOf(article);
    if (currentIndex < 0) return null;

    const pageArticle = articles.find((candidate) => (
      getArticleContext(candidate).statusId === pageStatusId
    ));

    let originalArticle = null;
    if (pageArticle && pageArticle !== article) {
      originalArticle = pageArticle;
    } else if (pageArticle === article) {
      originalArticle = articles
        .slice(0, currentIndex)
        .find((candidate) => (
          findPrimaryTextElement(candidate) || getArticleImages(candidate).length
        ));
    }

    if (!originalArticle || originalArticle === article) return null;

    const originalTextElement = findPrimaryTextElement(originalArticle);
    const originalText = originalTextElement?.innerText?.trim() || "";
    const images = getArticleImages(originalArticle);
    if (!originalText && !images.length) return null;

    const context = getArticleContext(originalArticle);
    return {
      text: originalText,
      author: context.author,
      url: context.url,
      images
    };
  }

  function getArticleImages(article) {
    const images = [];
    const seen = new Set();

    for (const image of article.querySelectorAll("img")) {
      if (image.closest(ARTICLE_SELECTOR) !== article) continue;
      addMedia(image.currentSrc || image.src, image.alt);
    }

    for (const video of article.querySelectorAll("video[poster]")) {
      if (video.closest(ARTICLE_SELECTOR) !== article) continue;
      addMedia(video.poster, "视频封面");
    }

    return images.slice(0, 4);

    function addMedia(source, alt = "") {
      const url = normalizeTweetMediaUrl(source);
      if (!url || seen.has(url)) return;
      seen.add(url);
      images.push({
        url,
        alt: String(alt || "").trim().slice(0, 500)
      });
    }
  }

  function normalizeTweetMediaUrl(source) {
    try {
      const url = new URL(String(source || ""));
      if (url.protocol !== "https:" || url.hostname !== "pbs.twimg.com") return "";
      const isMedia = url.pathname.startsWith("/media/")
        || url.pathname.includes("_video_thumb/")
        || url.pathname.includes("/amplify_video_thumb/");
      if (!isMedia) return "";

      if (url.pathname.startsWith("/media/") && url.searchParams.has("name")) {
        url.searchParams.set("name", "large");
      }
      return url.href;
    } catch {
      return "";
    }
  }

  function getStatusId(url) {
    return String(url || "").match(/\/status\/(\d+)/)?.[1] || "";
  }

  function setTriggerState(trigger, state, label) {
    trigger.dataset.state = state;
    trigger.disabled = state === "loading";
    trigger.setAttribute("aria-busy", state === "loading" ? "true" : "false");
    const labelNode = trigger.querySelector("span");
    if (labelNode) labelNode.textContent = label;
  }

  function actionButton(label, icon) {
    const button = element("button", "xrp-action");
    button.type = "button";
    button.innerHTML = `${icon}<span>${label}</span>`;
    return button;
  }

  function element(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function sparkIcon() {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8"/></svg>';
  }

  function copyIcon() {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
  }

  function collapseIcon() {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="m6 9 6 6 6-6"/></svg>';
  }

  function settingsIcon() {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>';
  }
})();
