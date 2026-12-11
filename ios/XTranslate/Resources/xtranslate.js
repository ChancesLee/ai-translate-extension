(() => {
  "use strict";

  const hosts = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
  if (!hosts.has(location.hostname) || globalThis.xTranslate) return;

  const bridge = window.webkit.messageHandlers.xTranslateBridge;
  const documentID = crypto.randomUUID();
  const textSelector = '[data-testid="tweetText"], [data-testid="UserDescription"]';
  const appPromptIDs = [
    '[data-testid="appBarOpenInApp"]', '[data-testid="openInAppBanner"]', '[data-testid="appInstallBanner"]',
    '[data-testid="appInstallPrompt"]', '[data-testid="downloadAppPrompt"]'
  ].join(", ");
  const appPromptSelector = [
    appPromptIDs, '[role="dialog"]', '[role="banner"]',
    '[role="alertdialog"]', '[role="alert"]', 'a[href^="twitter://"]', 'a[href^="x://"]',
    'a[href*="apps.apple.com/"][href*="id333903271"]'
  ].join(", ");
  const articleSelector = 'article[data-testid="tweet"], article[role="article"]';
  const adCellSelector = '[data-testid="cellInnerDiv"]';
  const adPlacement = '[data-testid="placementTracking"]';
  const adIndicator = '[data-testid="promotedIndicator"], [data-testid="promotedBadge"], [data-testid="adBadge"]';
  const adLabels = /^(?:ad|ads|advertisement|promoted|sponsored|广告|廣告|推广|推廣|プロモーション|広告|광고|gesponsert|publicité|promocionado|patrocinado)$/iu;
  const appLabels = /(?:open|continue|view) in (?:the )?(?:x|twitter)(?: app)?|(?:get|download|install) (?:the )?(?:x|twitter) app|(?:在|用|使用)\s*(?:x|twitter)\s*(?:app|应用|應用)?\s*(?:中)?\s*(?:打开|開啟|繼續|继续|查看)|(?:下载|下載|安装|安裝)\s*(?:x|twitter)|(?:x|twitter)アプリで開く/iu;
  const forYouLabels = /^(?:for you|为你推荐|為你推薦|推荐|推薦|为你|為你|おすすめ|추천|pour vous|para ti|para você|für dich|per te|для вас)$/iu;
  const followingLabels = /^(?:following|正在关注|正在關注|已关注|已關注|关注|關注|フォロー中|팔로잉|abonnements|siguiendo|seguindo|folge ich|gefolgt|seguiti|подписки)$/iu;
  const historyLabels = /^(?:history|历史记录|歷史記錄|浏览历史|瀏覽歷史|履歴|기록)$/iu;
  const historyStorageKey = "xt_history_href";

  const states = new Map();
  const visible = new Set();
  const pending = new Map();
  const dirtyRoots = new Set();
  const dirtyTexts = new Set();
  const dirtyAds = new Set();
  const dirtyPrompts = new Set();
  const root = document.documentElement;
  const darkPreference = matchMedia("(prefers-color-scheme: dark)");
  let config;
  let counter = 0;
  let autoPending = 0;
  let scheduled = false;
  let pumpScheduled = false;
  let prune = false;
  let lastTheme;
  let themeDirty = true;
  let markedBottomBar = null;
  let navButton = null;
  let historyButton = null;
  let hiddenNotifyLink = null;
  let hiddenMessagesLink = null;
  let lastFollowingAttempt;
  let lastPathname = location.pathname;
  let pageActive = true;

  function triggerPageTransition() {
    if (location.pathname === lastPathname) return;
    lastPathname = location.pathname;
    const primary = document.querySelector('[data-testid="primaryColumn"]');
    if (!primary) return;
    primary.classList.remove("xt-page-enter");
    requestAnimationFrame(() => {
      primary.classList.add("xt-page-enter");
    });
  }

  function post(type, payload = {}) {
    bridge.postMessage({ type, document: documentID, ...payload });
  }

  function installStyles() {
    const css = globalThis.xTranslateCSS;
    if ("adoptedStyleSheets" in document && typeof CSSStyleSheet.prototype.replaceSync === "function") {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } else {
      const style = document.createElement("style");
      style.dataset.xtUi = "";
      style.textContent = css;
      (document.head || root).append(style);
    }
  }

  function lockViewport() {
    const meta = document.querySelector('meta[name="viewport"]');
    const viewport = meta || document.createElement("meta");
    viewport.name = "viewport";
    const userOptions = viewport.content.split(",").map(item => item.trim()).filter(item =>
      item && !/^(?:initial-scale|maximum-scale|user-scalable)\s*=/i.test(item)
    );
    if (!userOptions.some(item => /^width\s*=/i.test(item))) userOptions.unshift("width=device-width");
    const content = [...userOptions, "initial-scale=1", "maximum-scale=1", "user-scalable=no", "viewport-fit=cover"].join(", ");
    if (viewport.content !== content) viewport.content = content;
    if (!meta) (document.head || root).append(viewport);
  }

  function reportTheme() {
    if (!themeDirty && lastTheme) return;
    themeDirty = false;
    const rgbTheme = value => {
      const code = value.trim().toUpperCase();
      if (["#FFFFFF", "#15202B", "#000000"].includes(code)) return code;
      const match = value.match(/^rgba?\((\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)(?:\s*[,/]\s*([\d.]+))?\)$/i);
      if (!match || (match[4] != null && Number(match[4]) < 0.99)) return null;
      const hex = "#" + match.slice(1, 4).map(channel => Number(channel).toString(16).padStart(2, "0")).join("").toUpperCase();
      return ["#FFFFFF", "#15202B", "#000000"].includes(hex) ? hex : null;
    };
    const shell = [document.body, root, document.getElementById("react-root"), document.querySelector('[data-testid="primaryColumn"]')];
    const themeMeta = Array.from(document.querySelectorAll('meta[name="theme-color"]'))
      .find(meta => !meta.media || matchMedia(meta.media).matches);
    const color = shell.filter(Boolean).map(element => rgbTheme(getComputedStyle(element).backgroundColor)).find(Boolean)
      || (themeMeta && rgbTheme(themeMeta.content)) || (darkPreference.matches ? "#000000" : "#FFFFFF");
    if (color !== lastTheme) {
      lastTheme = color;
      root.dataset.xtTheme = color === "#FFFFFF" ? "light" : "dark";
      root.style.setProperty("--xt-surface", color);
      const glass = color === "#FFFFFF"
        ? "rgba(255, 255, 255, 0.82)"
        : color === "#15202B"
          ? "rgba(21, 32, 43, 0.82)"
          : "rgba(0, 0, 0, 0.80)";
      root.style.setProperty("--xt-glass", glass);
      post("theme", { color });
    }
  }

  function getHistoryPath() {
    try {
      const saved = localStorage.getItem(historyStorageKey);
      if (saved && saved.startsWith("/")) return saved;
    } catch {}
    return "/i/history";
  }

  function navigateInternal(path) {
    const target = path.startsWith("/") ? path : "/" + path;
    if (location.pathname === target) return;
    // 优先复用页面中已有的原生 React 路由链接，避免整页闪白重载
    const existing = document.querySelector(`a[href="${CSS.escape(target)}"]:not([data-xt-ui])`);
    if (existing instanceof HTMLElement) {
      existing.click();
      return;
    }
    const beforeHref = location.href;
    const beforeTitle = document.title;
    try {
      history.pushState({}, "", target);
      window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    } catch {
      location.assign(target);
      return;
    }
    setTimeout(() => {
      if (location.href === beforeHref || (location.pathname === target && document.title === beforeTitle && !document.querySelector('[data-testid="primaryColumn"]'))) {
        location.assign(target);
      }
    }, 240);
  }

  function clickHiddenNavOrNavigate(linkRef, fallbackPath) {
    // 先尝试关闭侧栏抽屉
    const closeBtn = document.querySelector('[data-testid="Drawer"] [aria-label="Close"], [data-testid="Drawer"] [aria-label="关闭"]');
    if (closeBtn instanceof HTMLElement) closeBtn.click();
    if (linkRef?.isConnected) {
      linkRef.click();
      return;
    }
    navigateInternal(fallbackPath);
  }

  function ensureBottomNavButtons(bar) {
    if (!bar?.isConnected) return;
    const nav = bar.matches('nav[role="navigation"]') ? bar : bar.querySelector('nav[role="navigation"]');
    if (!nav) return;

    // 隐藏底栏原有的「通知」与「私信」，移至头像侧栏菜单
    hiddenNotifyLink = nav.querySelector('a[href="/notifications"], a[data-testid="AppTabBar_Notifications_Link"]');
    hiddenMessagesLink = nav.querySelector('a[href="/messages"], a[href="/i/chat"], a[data-testid="AppTabBar_DirectMessage_Link"]');
    if (hiddenNotifyLink) hiddenNotifyLink.setAttribute("data-xt-nav-moved", "");
    if (hiddenMessagesLink) hiddenMessagesLink.setAttribute("data-xt-nav-moved", "");

    // 1. 底部「History」按钮（从侧栏移到底部）
    let hist = nav.querySelector("[data-xt-history-btn]");
    if (!hist) {
      hist = document.createElement("button");
      hist.type = "button";
      hist.className = "xt-nav-btn";
      hist.dataset.xtUi = "";
      hist.dataset.xtHistoryBtn = "";
      hist.setAttribute("aria-label", "History");
      hist.innerHTML =
        '<span class="xt-nav-icon-wrap">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
        '<path d="M4 4.5C4 3.12 5.119 2 6.5 2h11C18.881 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5zM6.5 4c-.276 0-.5.22-.5.5v14.56l6-4.29 6 4.29V4.5c0-.28-.224-.5-.5-.5h-11z"/>' +
        '</svg>' +
        '</span>';
      hist.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        post("haptic");
        navigateInternal(getHistoryPath());
      });
      nav.append(hist);
    }
    historyButton = hist;

    // 2. 底部「设置」齿轮按钮
    let button = nav.querySelector("[data-xt-nav-btn]");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "xt-nav-btn";
      button.dataset.xtUi = "";
      button.dataset.xtNavBtn = "";
      button.setAttribute("aria-label", "打开翻译设置");
      button.innerHTML =
        '<span class="xt-nav-icon-wrap">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="3.2"/>' +
        '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' +
        '</svg>' +
        '<span class="xt-nav-dot"></span>' +
        '</span>';
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        post("controls");
      });
      nav.append(button);
    }
    navButton = button;
    button.dataset.xtAuto = config?.auto ? "true" : "false";
  }

  function syncDrawerMenu() {
    const drawer = document.querySelector('[data-testid="Drawer"], [role="dialog"] nav[role="navigation"]');
    if (!drawer) return;
    const container = drawer.matches('nav[role="navigation"]')
      ? drawer
      : (drawer.querySelector('nav[role="navigation"]') || drawer);

    // 1. 找到侧栏里的 History 项：记住真实路径并隐藏
    const links = Array.from(container.querySelectorAll('a[href], [role="link"], [role="menuitem"]'));
    let insertAnchor = null;
    for (const item of links) {
      if (item.hasAttribute("data-xt-ui")) continue;
      if (!insertAnchor && item.matches('a[href]')) insertAnchor = item;
      const href = item.getAttribute("href") || "";
      const text = (item.textContent || "").trim();
      if (/\/history(?:\/|$|\?)/i.test(href) || historyLabels.test(text)) {
        if (href && href.startsWith("/")) {
          try { localStorage.setItem(historyStorageKey, href); } catch {}
        }
        item.setAttribute("data-xt-drawer-moved", "");
      }
    }

    // 2. 在侧栏菜单中注入「Notifications」和「Messages」
    if (!insertAnchor || !insertAnchor.parentElement) return;
    const host = insertAnchor.parentElement;
    if (host.querySelector("[data-xt-drawer-notify]")) return;

    const makeDrawerItem = (attr, label, svgPath, onClick) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "xt-drawer-item";
      btn.dataset.xtUi = "";
      btn.setAttribute(attr, "");
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        svgPath + '</svg><span>' + label + '</span>';
      btn.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        post("haptic");
        onClick();
      });
      return btn;
    };

    const notifyBtn = makeDrawerItem(
      "data-xt-drawer-notify",
      "Notifications",
      '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
      () => clickHiddenNavOrNavigate(hiddenNotifyLink, "/notifications")
    );
    const messagesBtn = makeDrawerItem(
      "data-xt-drawer-messages",
      "Messages",
      '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
      () => clickHiddenNavOrNavigate(hiddenMessagesLink, "/messages")
    );

    insertAnchor.after(notifyBtn, messagesBtn);
  }

  function markChromeBars() {
    syncDrawerMenu();
    const directBar = document.querySelector('[data-testid="BottomBar"]');
    if (directBar && directBar !== markedBottomBar) {
      directBar.setAttribute("data-xt-bottom-bar", "");
      markedBottomBar = directBar;
    }
    if (markedBottomBar?.isConnected && navButton?.isConnected && historyButton?.isConnected
        && markedBottomBar.contains(navButton) && markedBottomBar.contains(historyButton)) {
      navButton.dataset.xtAuto = config?.auto ? "true" : "false";
      return;
    }
    const viewportHeight = window.innerHeight || root.clientHeight;
    if (!markedBottomBar?.isConnected || !markedBottomBar.querySelector('nav[role="navigation"]')) {
      markedBottomBar = null;
      const candidates = document.querySelectorAll('[data-testid="BottomBar"], nav[role="navigation"]');
      for (const el of candidates) {
        if (el.closest('[role="dialog"], [data-testid="Drawer"]')) continue;
        if (el.getAttribute("data-testid") === "BottomBar") {
          el.setAttribute("data-xt-bottom-bar", "");
          markedBottomBar = el;
          break;
        }
        let target = el;
        for (let depth = 0; depth < 4 && target; depth++) {
          const style = getComputedStyle(target);
          if (style.position === "fixed") {
            const rect = target.getBoundingClientRect();
            if (rect.height > 20 && rect.height <= 120 && rect.bottom >= viewportHeight - 16 && rect.width >= window.innerWidth * 0.8) {
              target.setAttribute("data-xt-bottom-bar", "");
              markedBottomBar = target;
              break;
            }
            break;
          }
          target = target.parentElement;
        }
        if (markedBottomBar) break;
      }
    }
    if (markedBottomBar) ensureBottomNavButtons(markedBottomBar);
  }

  function isNoiseText(text) {
    if (!text) return true;
    const cleaned = text
      .replace(/⟦\/?\d+⟧/gu, "")
      .replace(/https?:\/\/\S+/giu, "")
      .replace(/\bwww\.\S+/giu, "")
      .replace(/(?:^|\s)[@#$][\w\u4e00-\u9fff.-]+/gu, " ")
      .replace(/[\d\s.,:;!?'"()[\]{}<>~`@#$%^&*_+=|\\\/—–…·•£€¥$¢%+-]+/gu, "")
      .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "")
      .trim();
    if (!cleaned) return true;
    // 仅剩单个无意义 ASCII 字符或极短噪音不发请求
    if (cleaned.length <= 1 && /^[A-Za-z]$/.test(cleaned)) return true;
    return false;
  }

  function isAlreadyTargetLanguage(source, targetLanguage) {
    if (!source?.text || !targetLanguage) return false;
    if (isNoiseText(source.text)) return true;
    const target = targetLanguage.toLowerCase();
    const targetPrimary = target.split("-")[0];
    const sourceLang = (source.lang || "").toLowerCase();
    const sourcePrimary = sourceLang.split("-")[0];

    if (sourceLang) {
      if (targetPrimary === "zh" && sourcePrimary === "zh") return true;
      if (targetPrimary !== "zh" && sourcePrimary === targetPrimary) return true;
    }

    const cleaned = source.text
      .replace(/⟦\/?\d+⟧/gu, "")
      .replace(/https?:\/\/\S+/giu, "")
      .replace(/[@#][\w\u4e00-\u9fff]+/gu, "")
      .trim();
    if (!cleaned) return true;

    if (targetPrimary === "zh") {
      const hasKana = /[\u3040-\u30ff]/u.test(cleaned);
      const hasHangul = /[\uac00-\ud7af]/u.test(cleaned);
      if (hasKana || hasHangul) return false;
      const hanCount = (cleaned.match(/[\u4e00-\u9fff]/gu) || []).length;
      const latinCount = (cleaned.match(/[A-Za-z]/gu) || []).length;
      if (hanCount >= 4 && hanCount >= latinCount) return true;
      if (hanCount > 0 && latinCount === 0) return true;
    }
    return false;
  }

  function webURL(value) {
    if (!value) return null;
    try {
      const url = new URL(value, location.href);
      return ["https:", "http:"].includes(url.protocol) ? url : null;
    } catch {
      return null;
    }
  }

  function expandedURL(anchor) {
    const url = webURL(anchor.getAttribute("href"));
    if (url?.hostname !== "t.co") return null;
    for (const value of [anchor.dataset.expandedUrl, anchor.getAttribute("title")]) {
      if (!value || !/^https?:\/\//i.test(value)) continue;
      const expanded = webURL(value);
      if (expanded && expanded.hostname !== "t.co") return expanded;
    }
    return null;
  }

  function readText(node) {
    const links = [];
    let text = "";
    const plain = /⟦\/?\d+⟧/u.test(node.textContent);
    function walk(item) {
      if (item.nodeType === Node.TEXT_NODE) {
        text += item.data;
        return;
      }
      if (!(item instanceof Element) || item.hasAttribute("data-xt-ui") || item.getAttribute("aria-hidden") === "true") return;
      if (item.tagName === "BR") {
        text += "\n";
      } else if (item.tagName === "IMG") {
        text += item.getAttribute("alt") || "";
      } else if (item !== node && item.matches('button, [role="button"], [data-testid="tweet-text-show-more-link"]')) {
        return;
      } else {
        const url = !plain && item.tagName === "A" ? webURL(item.getAttribute("href")) : null;
        if (url) {
          const index = links.length;
          links.push({ href: url.href, expanded: expandedURL(item)?.href });
          text += "⟦" + index + "⟧";
          item.childNodes.forEach(walk);
          text += "⟦/" + index + "⟧";
        } else {
          item.childNodes.forEach(walk);
        }
      }
    }
    walk(node);
    return {
      text: text.trim(),
      links,
      lang: (node.getAttribute("lang") || "").toLowerCase()
    };
  }

  function appendTranslation(container, state) {
    const { links } = state.source;
    if (!links.length) {
      container.textContent = state.translation;
      return;
    }
    const pattern = /⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/gu;
    let offset = 0;
    for (const match of state.translation.matchAll(pattern)) {
      container.append(state.translation.slice(offset, match.index));
      const link = links[Number(match[1])];
      const anchor = document.createElement("a");
      anchor.href = link.href;
      if (link.expanded) anchor.dataset.expandedUrl = link.expanded;
      anchor.textContent = match[2];
      container.append(anchor);
      offset = match.index + match[0].length;
    }
    container.append(state.translation.slice(offset));
  }

  function render(state) {
    if (!state.node.isConnected || !config) return;
    const translated = typeof state.translation === "string";
    const streaming = Boolean(state.requestID && typeof state.partial === "string" && state.partial.length > 0);
    const different = translated && state.translation !== state.source.text;
    const showing = (different && !state.showOriginal) || streaming;
    const immersion = !streaming && showing && config.display === "immersion";
    const manual = !config.auto || !config.configured;
    const sameLanguage = !translated && !state.error && !state.requestID
      && isAlreadyTargetLanguage(state.source, config.targetLanguage);
    const showButton = !sameLanguage && (manual || different || Boolean(state.error));
    const showUnchanged = manual && translated && !different;
    state.wantsUI = showing || showButton;
    state.node.toggleAttribute("data-xt-replaced", immersion);

    if (!state.wantsUI) {
      state.ui?.remove();
      return;
    }
    if (!state.ui) {
      const ui = document.createElement("div");
      ui.dataset.xtUi = "";
      ui.className = "xt-content";
      const output = document.createElement("div");
      output.className = "xt-output";
      output.dir = "auto";
      const controls = document.createElement("div");
      controls.className = "xt-controls";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "xt-button";
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        post("haptic");
        if (state.requestID) {
          cancel(state, false);
          render(state);
        } else if (typeof state.translation === "string") {
          state.showOriginal = !state.showOriginal;
          render(state);
        } else if (!config.configured) {
          post("controls");
        } else {
          request(state, false);
        }
      });
      const status = document.createElement("span");
      status.className = "xt-status";
      status.setAttribute("role", "status");
      controls.append(button, status);
      ui.append(output, controls);
      Object.assign(state, { ui, output, controls, button, status });
    }
    if (state.node.nextElementSibling !== state.ui) state.node.after(state.ui);
    state.output.hidden = !showing;
    state.output.classList.toggle("xt-immersion", immersion);
    state.output.lang = config.targetLanguage;
    if (streaming) {
      const displayPartial = state.partial.replace(/⟦\/?\d*⟧?/gu, "");
      if (state.renderedPartial !== displayPartial) {
        state.output.textContent = displayPartial;
        state.renderedPartial = displayPartial;
        state.renderedTranslation = undefined;
      }
    } else if (showing && state.renderedTranslation !== state.translation) {
      state.output.replaceChildren();
      appendTranslation(state.output, state);
      state.renderedTranslation = state.translation;
      state.renderedPartial = undefined;
    }
    state.controls.hidden = !showButton;
    state.button.hidden = showUnchanged;
    state.ui.classList.toggle("xt-loading", Boolean(state.requestID));
    state.button.textContent = state.requestID ? "取消翻译" : state.error ? "重试翻译" : different
      ? (state.showOriginal ? "显示译文" : "收起译文") : "翻译";
    state.button.setAttribute("aria-label", different
      ? (state.showOriginal ? "显示译文" : "收起译文")
      : state.error ? "重试翻译" : state.requestID ? "取消翻译" : "翻译");
    state.status.textContent = state.error || (showUnchanged ? "已是目标语言" : "");
  }

  function request(state, automatic) {
    if (!pageActive || !config?.configured || state.requestID || state.translation !== undefined || !state.source.text) return;
    state.error = "";
    state.partial = undefined;
    state.renderedPartial = undefined;
    const id = documentID + ":" + (++counter);
    state.requestID = id;
    pending.set(id, { state, automatic });
    if (automatic) autoPending++;
    render(state);
    post("translate", { id, text: state.source.text, automatic, revision: config.revision });
  }

  function completed(id) {
    const item = pending.get(id);
    if (!item) return null;
    pending.delete(id);
    item.state.requestID = null;
    if (item.automatic) autoPending--;
    schedulePump();
    return item;
  }

  function cancel(state, onlyAuto = false) {
    const id = state.requestID;
    if (!id || (onlyAuto && !pending.get(id)?.automatic)) return;
    completed(id);
    post("cancel", { id });
  }

  function schedulePump() {
    if (pumpScheduled) return;
    pumpScheduled = true;
    requestAnimationFrame(() => {
      pumpScheduled = false;
      if (!pageActive || !config?.auto || !config.configured) return;
      for (const state of visible) {
        if (autoPending >= 3) break;
        if (state.error || state.requestID || state.translation !== undefined || !state.node.isConnected) continue;
        if (isAlreadyTargetLanguage(state.source, config.targetLanguage)) continue;
        request(state, true);
      }
    });
  }

  const intersection = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const state = states.get(entry.target);
      if (!state) continue;
      if (entry.isIntersecting) {
        visible.add(state);
      } else {
        visible.delete(state);
        cancel(state, true);
        render(state);
      }
    }
    schedulePump();
  });

  function discard(state) {
    cancel(state);
    visible.delete(state);
    intersection.unobserve(state.node);
    state.node.removeAttribute("data-xt-replaced");
    state.ui?.remove();
    states.delete(state.node);
  }

  function resetTranslation(state) {
    cancel(state);
    state.translation = undefined;
    state.renderedTranslation = undefined;
    state.partial = undefined;
    state.renderedPartial = undefined;
    state.showOriginal = false;
    state.error = "";
  }

  function syncText(node) {
    let state = states.get(node);
    if (!node.isConnected || !node.matches(textSelector)) {
      if (state) discard(state);
      return;
    }
    const source = readText(node);
    if (!source.text) {
      if (state) discard(state);
      return;
    }
    const signature = JSON.stringify(source);
    if (!state) {
      state = { node, source, signature };
      states.set(node, state);
      intersection.observe(node);
    } else if (state.signature !== signature) {
      resetTranslation(state);
      Object.assign(state, { source, signature });
    }
    render(state);
  }

  function markAd(cell) {
    if (!cell.isConnected) return;
    const article = cell.matches(articleSelector) ? cell : cell.querySelector(articleSelector);
    const hasPlacement = article?.closest(adPlacement) || article?.querySelector(adPlacement) || cell.matches(adPlacement);
    const badge = article && Array.from(article.querySelectorAll('span, [data-testid="socialContext"]')).some(label =>
      label.childElementCount === 0 && !label.closest(textSelector + ', [data-testid="User-Name"], a, time, [data-xt-ui]')
        && adLabels.test(label.textContent.trim())
    );
    cell.toggleAttribute("data-xt-ad", Boolean(article && (hasPlacement || cell.querySelector(adIndicator) || badge)));
  }

  function markPrompt(element) {
    if (!element.isConnected) return;
    const direct = element.matches(appPromptIDs);
    const explicitLink = element.matches("a") || element.querySelector('a[href^="twitter://"], a[href^="x://"], a[href*="id333903271"]');
    const text = (element.textContent || "").trim();
    const isPrompt = direct || (text.length < 700 && appLabels.test(text)
        && (explicitLink || element.matches('[role="dialog"], [role="alertdialog"], [role="alert"], [role="banner"]')));
    element.toggleAttribute("data-xt-prompt", Boolean(isPrompt));
  }

  function updateHomeTabs() {
    const marked = document.querySelector("[data-xt-for-you]");
    if (!config?.hideForYou || !/^\/home\/?$/.test(location.pathname)) {
      marked?.removeAttribute("data-xt-for-you");
      lastFollowingAttempt = undefined;
      return;
    }
    const primary = document.querySelector('[data-testid="primaryColumn"]');
    const tablist = primary?.querySelector('[role="tablist"]');
    const tabs = Array.from(tablist?.querySelectorAll('[role="tab"]') || []);
    if (tabs.length < 2) return;
    const name = tab => (tab.getAttribute("aria-label") || tab.textContent).trim();
    const forYou = tabs.find(tab => forYouLabels.test(name(tab))) || tabs[0];
    const following = tabs.find(tab => followingLabels.test(name(tab))) || tabs[1];
    if (forYou === following) return;
    const wrapper = forYou.parentElement;
    const hide = wrapper?.getAttribute("role") === "presentation" && wrapper.childElementCount === 1 ? wrapper : forYou;
    if (marked && marked !== hide) marked.removeAttribute("data-xt-for-you");
    if (forYou.getAttribute("aria-selected") === "true" && following !== lastFollowingAttempt) {
      lastFollowingAttempt = following;
      following.click();
    } else if (following.getAttribute("aria-selected") === "true") {
      lastFollowingAttempt = undefined;
    }
    hide.setAttribute("data-xt-for-you", "");
  }

  function collectFrom(element, selector, accept) {
    if (element.matches(selector)) accept(element);
    element.querySelectorAll(selector).forEach(accept);
  }

  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (!pageActive) return;
      if (prune) {
        prune = false;
        for (const state of states.values()) {
          if (!state.node.isConnected) discard(state);
          else if (state.wantsUI && state.node.nextElementSibling !== state.ui) dirtyTexts.add(state.node);
        }
      }
      const roots = [...dirtyRoots].filter(element => element.isConnected);
      dirtyRoots.clear();
      for (const element of roots) {
        collectFrom(element, textSelector, node => dirtyTexts.add(node));
        collectFrom(element, articleSelector, article => dirtyAds.add(article.closest(adCellSelector) || article.closest(adPlacement) || article));
        collectFrom(element, appPromptSelector, prompt => dirtyPrompts.add(prompt));
      }
      for (const node of dirtyTexts) syncText(node);
      for (const cell of dirtyAds) markAd(cell);
      for (const prompt of dirtyPrompts) markPrompt(prompt);
      dirtyTexts.clear();
      dirtyAds.clear();
      dirtyPrompts.clear();
      updateHomeTabs();
      lockViewport();
      reportTheme();
      markChromeBars();
      schedulePump();
    });
  }

  const observer = new MutationObserver(mutations => {
    let changed = false;
    for (const mutation of mutations) {
      const element = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (!element || element.closest("[data-xt-ui]")) continue;
      if (mutation.type === "attributes" && ["style", "class"].includes(mutation.attributeName)) {
        if (element === root || element === document.body || element.id === "react-root"
            || element.getAttribute("data-testid") === "primaryColumn") {
          themeDirty = true;
          changed = true;
        }
        continue;
      }
      if (mutation.type === "childList") {
        const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
        if (nodes.length && nodes.every(node => node instanceof Element && node.hasAttribute("data-xt-ui"))) {
          if (mutation.removedNodes.length) {
            prune = true;
            changed = true;
          }
          continue;
        }
        for (const node of mutation.addedNodes) {
          if (node instanceof Element) dirtyRoots.add(node);
        }
        if (mutation.removedNodes.length) prune = true;
      }
      const text = element.closest(textSelector);
      if (text) dirtyTexts.add(text);
      else if (states.has(element)) dirtyTexts.add(element);
      const cell = element.closest(adCellSelector) || element.closest(adPlacement) || element.closest(articleSelector);
      if (cell) dirtyAds.add(cell);
      const prompt = element.closest(appPromptSelector);
      if (prompt) dirtyPrompts.add(prompt);
      changed = true;
    }
    if (changed) scheduleScan();
  });

  globalThis.xTranslate = {
    configure(next) {
      if (next.document !== documentID) return;
      const previous = config;
      config = next;
      root.toggleAttribute("data-xt-hide-prompts", next.hideAppPrompts);
      root.toggleAttribute("data-xt-hide-ads", next.hidePromoted);
      root.toggleAttribute("data-xt-hide-for-you", next.hideForYou);
      for (const state of states.values()) {
        if (previous?.revision !== next.revision) resetTranslation(state);
        else if (!next.auto) cancel(state, true);
        render(state);
      }
      updateHomeTabs();
      markChromeBars();
      schedulePump();
    },
    progress(result) {
      if (result.document !== documentID) return;
      const item = pending.get(result.id);
      if (!item || !item.state.node.isConnected) return;
      item.state.partial = result.text;
      render(item.state);
    },
    resolve(result) {
      if (result.document !== documentID) return;
      const requested = pending.get(result.id);
      if (requested) syncText(requested.state.node);
      const item = completed(result.id);
      if (!item || !item.state.node.isConnected) return;
      const { state } = item;
      state.partial = undefined;
      state.renderedPartial = undefined;
      if (result.error) state.error = result.error;
      else state.translation = result.text;
      render(state);
    },
    scrollToTop(command) {
      if (command.document !== documentID) return;
      window.scrollTo({ top: 0, behavior: "smooth" });
      let element = document.querySelector('[data-testid="primaryColumn"]');
      while (element && element !== document.body) {
        if (element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY)) {
          element.scrollTo({ top: 0, behavior: "smooth" });
        }
        element = element.parentElement;
      }
    }
  };

  document.addEventListener("click", event => {
    if (!event.isTrusted || event.defaultPrevented) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    const url = anchor && expandedURL(anchor);
    if (!url) return;
    event.preventDefault();
    event.stopPropagation();
    post("link", { url: url.href });
  }, true);

  // 只读记录页面加载的 video.twimg.com 媒体地址，供长按保存 blob 视频兜底使用
  const recentVideoURLs = [];
  function recordVideoURL(raw) {
    if (typeof raw !== "string") return;
    if (!raw.includes("video.twimg.com/")) return;
    if (!/\.(?:mp4|m3u8)(?:\?|$)/i.test(raw)) return;
    const idx = recentVideoURLs.indexOf(raw);
    if (idx >= 0) recentVideoURLs.splice(idx, 1);
    recentVideoURLs.unshift(raw);
    if (recentVideoURLs.length > 30) recentVideoURLs.length = 30;
  }
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (input, init) {
      try {
        recordVideoURL(typeof input === "string" ? input : input?.url);
      } catch {}
      return origFetch.apply(this, arguments);
    };
  }
  const origXHROpen = XMLHttpRequest.prototype.open;
  if (typeof origXHROpen === "function") {
    XMLHttpRequest.prototype.open = function (method, url) {
      try { recordVideoURL(typeof url === "string" ? url : String(url || "")); } catch {}
      return origXHROpen.apply(this, arguments);
    };
  }

  // 长按推文图片 / GIF / 视频触发原生保存/分享菜单
  let longPressTimer = null;
  let longPressStart = null;
  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    longPressStart = null;
  }
  function highResImageURL(img) {
    const raw = img.currentSrc || img.src;
    if (!raw || raw.includes("profile_images") || raw.includes("/emoji/")) return null;
    const url = webURL(raw);
    if (!url) return null;
    if (url.hostname === "pbs.twimg.com" && url.pathname.includes("/media/")) {
      const name = url.searchParams.get("name");
      if (!name || ["small", "medium", "360x360", "900x900"].includes(name)) {
        url.searchParams.set("name", "large");
      }
      return url.href;
    }
    return img.naturalWidth >= 200 && img.naturalHeight >= 200 ? url.href : null;
  }
  function resolveVideoURL(target) {
    const player = target.closest('[data-testid="videoPlayer"], [data-testid="videoComponent"], video');
    if (!player) return null;
    const video = player.matches("video") ? player : player.querySelector("video");
    if (!video) return null;
    const directCandidates = [
      video.currentSrc,
      video.getAttribute("src"),
      video.querySelector("source")?.src
    ].filter(Boolean);
    for (const candidate of directCandidates) {
      if (/^https?:\/\//i.test(candidate)) return candidate;
    }
    // 兜底：从页面加载记录里优先取最近的直链 mp4，其次 m3u8
    const mp4 = recentVideoURLs.find(u => /\.mp4(?:\?|$)/i.test(u));
    if (mp4) return mp4;
    const hls = recentVideoURLs.find(u => /\.m3u8(?:\?|$)/i.test(u));
    if (hls) return hls;
    return "UNAVAILABLE";
  }
  document.addEventListener("touchstart", event => {
    clearLongPress();
    if (event.touches.length !== 1 || !(event.target instanceof Element)) return;
    const videoURL = resolveVideoURL(event.target);
    const img = !videoURL ? event.target.closest("img") : null;
    const imageURL = img && highResImageURL(img);
    if (!videoURL && !imageURL) return;
    const touch = event.touches[0];
    longPressStart = { x: touch.clientX, y: touch.clientY };
    longPressTimer = setTimeout(() => {
      clearLongPress();
      if (videoURL === "UNAVAILABLE") {
        post("toast", { message: "暂未捕获到该视频直链，请先播放一下再长按" });
      } else if (videoURL) {
        post("mediaMenu", { kind: "video", url: videoURL });
      } else if (imageURL) {
        post("mediaMenu", { kind: "image", url: imageURL });
      }
    }, 480);
  }, { passive: true });
  document.addEventListener("touchmove", event => {
    if (!longPressStart || event.touches.length !== 1) {
      clearLongPress();
      return;
    }
    const touch = event.touches[0];
    if (Math.hypot(touch.clientX - longPressStart.x, touch.clientY - longPressStart.y) > 10) {
      clearLongPress();
    }
  }, { passive: true });
  document.addEventListener("touchend", clearLongPress, { passive: true });
  document.addEventListener("touchcancel", clearLongPress, { passive: true });

  window.addEventListener("pagehide", () => {
    pageActive = false;
    for (const state of states.values()) cancel(state);
  });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    pageActive = true;
    lastTheme = undefined;
    themeDirty = true;
    markedBottomBar = null;
    navButton = null;
    historyButton = null;
    post("ready");
    dirtyRoots.add(root);
    scheduleScan();
  });
  window.addEventListener("popstate", () => {
    markedBottomBar = null;
    navButton = null;
    historyButton = null;
    triggerPageTransition();
    scheduleScan();
  });
  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    if (typeof original === "function") {
      history[method] = function (...args) {
        const result = original.apply(this, args);
        markedBottomBar = null;
        triggerPageTransition();
        scheduleScan();
        return result;
      };
    }
  }
  darkPreference.addEventListener("change", () => {
    themeDirty = true;
    scheduleScan();
  });
  observer.observe(root, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ["class", "style", "content", "data-testid", "aria-selected", "href", "lang", "alt"]
  });
  installStyles();
  dirtyRoots.add(root);
  post("ready");
  scheduleScan();
  // 零开销底栏保活：发帖/回复弹窗关闭后若 React 重建了底栏，立即补回 History 与设置按钮
  setInterval(() => {
    if (pageActive && !document.hidden && (!navButton?.isConnected || !historyButton?.isConnected)) {
      markChromeBars();
    }
  }, 800);
})();
