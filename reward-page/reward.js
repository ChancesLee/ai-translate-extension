(function () {
  'use strict';

  const config = window.REWARD_AD_CONFIG || {};
  const params = new URLSearchParams(window.location.search);
  const extensionId = params.get('extensionId') || '';
  const sessionId = params.get('session') || '';
  const uiLanguage = params.get('lang') === 'en' ? 'en' : 'zh-CN';
  const rewardMinutes = Math.max(1, Number.parseInt(params.get('rewardMinutes') || '30', 10));
  const pointExpiryDays = Math.max(1, Number.parseInt(params.get('pointExpiryDays') || '5', 10));
  const watchButton = document.getElementById('watchAdButton');
  const closeButton = document.getElementById('closeButton');
  const statusPanel = document.getElementById('statusPanel');
  const statusText = document.getElementById('statusText');
  const testNotice = document.getElementById('testNotice');

  let rewardedSlot = null;
  let rewardGranted = false;
  let claimStarted = false;
  let loadTimer = null;

  const copy = {
    'zh-CN': {
      title: '观看一条广告，获得 1 积分',
      description: `广告由 Google Ad Manager 提供。积分有效期为 ${pointExpiryDays} 天，可兑换 ${rewardMinutes} 分钟使用时长。`,
      value: `积分 · ${pointExpiryDays} 天有效 · 可兑换 ${rewardMinutes} 分钟`,
      loading: '正在加载可用广告...',
      ready: '广告已准备好，请确认后观看',
      watching: '广告播放中，请完整观看',
      claiming: '广告已完成，正在发放积分...',
      granted: `领取成功，已获得 1 积分，有效期 ${pointExpiryDays} 天`,
      noFill: '暂时没有可用广告，请稍后再试',
      unsupported: '当前浏览器或页面不支持激励广告',
      incomplete: '广告未完整观看，本次没有获得积分',
      invalidSession: '奖励链接无效，请从扩展重新打开',
      extensionUnavailable: '无法连接扩展，请确认扩展已安装并从扩展内打开此页面',
      watch: '同意并观看广告',
      close: '暂不观看'
    },
    en: {
      title: 'Watch one ad and earn 1 point',
      description: `The ad is provided by Google Ad Manager. The point is valid for ${pointExpiryDays} days and can be redeemed for ${rewardMinutes} minutes.`,
      value: `point · valid for ${pointExpiryDays} days · worth ${rewardMinutes} minutes`,
      loading: 'Loading an available ad...',
      ready: 'Your ad is ready. Confirm to start watching',
      watching: 'Ad in progress. Watch it to completion',
      claiming: 'Ad completed. Adding your point...',
      granted: `Success. 1 point added and valid for ${pointExpiryDays} days`,
      noFill: 'No ad is available right now. Please try again later',
      unsupported: 'Rewarded ads are not supported on this browser or page',
      incomplete: 'The ad was not completed, so no point was granted',
      invalidSession: 'Invalid reward link. Reopen it from the extension',
      extensionUnavailable: 'Unable to reach the extension. Open this page from the installed extension',
      watch: 'Agree and watch ad',
      close: 'Not now'
    }
  }[uiLanguage];

  document.documentElement.lang = uiLanguage;
  document.getElementById('rewardTitle').textContent = copy.title;
  document.getElementById('rewardDescription').textContent = copy.description;
  document.getElementById('rewardValueText').textContent = copy.value;
  watchButton.textContent = copy.watch;
  closeButton.textContent = copy.close;
  testNotice.classList.toggle('hidden', config.mode !== 'test');

  function setStatus(state, message) {
    statusPanel.className = `status-panel ${state}`;
    statusText.textContent = message;
  }

  function destroyRewardedSlot() {
    if (!rewardedSlot || !window.googletag?.destroySlots) return;
    window.googletag.destroySlots([rewardedSlot]);
    rewardedSlot = null;
  }

  function claimReward() {
    if (claimStarted) return;
    claimStarted = true;
    rewardGranted = true;
    watchButton.disabled = true;
    setStatus('loading', copy.claiming);

    if (!window.chrome?.runtime?.sendMessage) {
      setStatus('error', copy.extensionUnavailable);
      return;
    }

    window.chrome.runtime.sendMessage(
      extensionId,
      { type: 'grantReward', sessionId },
      response => {
        const runtimeError = window.chrome.runtime.lastError;
        if (runtimeError || !response?.success) {
          setStatus('error', response?.error || copy.extensionUnavailable);
          return;
        }
        setStatus('success', copy.granted);
        closeButton.textContent = uiLanguage === 'en' ? 'Close' : '关闭页面';
      }
    );
  }

  function validateSession() {
    const validExtensionId = /^[a-p]{32}$/.test(extensionId);
    const validSessionId = /^[0-9a-f-]{36}$/i.test(sessionId);
    return validExtensionId && validSessionId;
  }

  closeButton.addEventListener('click', () => {
    destroyRewardedSlot();
    window.close();
  });

  if (!validateSession()) {
    setStatus('error', copy.invalidSession);
    return;
  }
  if (!config.adUnitPath) {
    setStatus('error', copy.noFill);
    return;
  }

  window.googletag = window.googletag || { cmd: [] };
  loadTimer = window.setTimeout(() => {
    if (!rewardedSlot || watchButton.disabled) {
      setStatus('error', copy.noFill);
    }
  }, Number(config.loadTimeoutMs) || 15000);

  window.googletag.cmd.push(() => {
    rewardedSlot = window.googletag.defineOutOfPageSlot(
      config.adUnitPath,
      window.googletag.enums.OutOfPageFormat.REWARDED
    );

    if (!rewardedSlot) {
      window.clearTimeout(loadTimer);
      setStatus('error', copy.unsupported);
      return;
    }

    rewardedSlot.addService(window.googletag.pubads());

    window.googletag.pubads().addEventListener('rewardedSlotReady', event => {
      window.clearTimeout(loadTimer);
      watchButton.disabled = false;
      setStatus('ready', copy.ready);
      watchButton.onclick = () => {
        watchButton.disabled = true;
        if (event.makeRewardedVisible()) {
          setStatus('watching', copy.watching);
        } else {
          setStatus('error', copy.unsupported);
        }
      };
    });

    window.googletag.pubads().addEventListener('rewardedSlotGranted', claimReward);

    window.googletag.pubads().addEventListener('rewardedSlotClosed', () => {
      destroyRewardedSlot();
      if (!rewardGranted) setStatus('error', copy.incomplete);
    });

    window.googletag.pubads().addEventListener('slotRenderEnded', event => {
      if (event.slot === rewardedSlot && event.isEmpty) {
        window.clearTimeout(loadTimer);
        watchButton.disabled = true;
        setStatus('error', copy.noFill);
      }
    });

    window.googletag.enableServices();
    window.googletag.display(rewardedSlot);
  });
})();
