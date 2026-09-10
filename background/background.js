/**
 * AI 翻译插件 - Background Service Worker
 * 处理 API 调用、消息路由、存储管理
 */

// 静态导入翻译协议与内置服务
import {
  AUTH_TYPES,
  PROTOCOLS,
  TRANSLATION_PROMPT_VERSION,
  getAllTranslators,
  normalizeProvider,
  translateText,
  translateBatch
} from '../lib/translators.js';
import { withTranslationCache, clearTranslationCache } from '../lib/translation-cache.js';

const ACTION_POPUP = 'popup/popup.html';
const CUSTOM_PROVIDERS_KEY = 'customProviders';
const PROVIDER_SECRETS_KEY = 'providerSecrets';
const ACCESS_STATE_KEY = 'accessEntitlement';
const REWARD_SESSION_KEY = 'activeRewardSession';
const INSTALLATION_ID_KEY = 'installationId';
const TRIAL_DURATION_MS = 2 * 60 * 60 * 1000;
const REWARD_DURATION_MS = 30 * 60 * 1000;
const POINT_EXPIRY_MS = 5 * 24 * 60 * 60 * 1000;
const REWARD_SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_DAILY_REWARDS = 6;
// 暂停商业化限制；保留原有试用、积分和授权记录，便于后续恢复。
const ACCESS_CONTROL_ENABLED = false;
const REWARD_FEATURE_ENABLED = false;
const BUYOUT_FEATURE_ENABLED = false;
const REWARD_PAGE_URL = '';
const PAYMENT_API_BASE_URL = 'http://localhost:8080/';
const PURCHASE_PRODUCT_ID = 'lifetime';
const PURCHASE_PRICE_LABEL = '¥0.01 / 永久版（沙箱）';
const SUPPORTED_PAYMENT_METHODS = new Set(['alipay']);
const TRUSTED_REWARD_ORIGINS = new Set([
  'http://localhost',
  'http://127.0.0.1'
]);
const actionStates = new Map();
const actionAnimations = new Map();
const actionStatusUpdates = new Map();
const activeTranslationRequests = new Map();
let migrationPromise = null;
let migrationCompleted = false;
let accessMutationQueue = Promise.resolve();
const TRANSLATING_BADGE_FRAMES = [
  { text: '翻', color: '#2563eb' },
  { text: '译', color: '#0f766e' },
  { text: '中', color: '#f59e0b' }
];

// ============ 翻译相关常量 ============

const LANGUAGES = [
  { code: 'auto', name: '自动检测', native: '自动检测' },
  { code: 'zh-CN', name: '简体中文', native: 'Chinese (Simplified)' },
  { code: 'zh-TW', name: '繁体中文', native: 'Chinese (Traditional)' },
  { code: 'en', name: '英语', native: 'English' },
  { code: 'ja', name: '日语', native: '日本語' },
  { code: 'ko', name: '韩语', native: '한국어' },
  { code: 'fr', name: '法语', native: 'Français' },
  { code: 'de', name: '德语', native: 'Deutsch' },
  { code: 'es', name: '西班牙语', native: 'Español' },
  { code: 'pt', name: '葡萄牙语', native: 'Português' },
  { code: 'ru', name: '俄语', native: 'Русский' },
  { code: 'ar', name: '阿拉伯语', native: 'العربية' },
  { code: 'hi', name: '印地语', native: 'हिन्दी' },
  { code: 'th', name: '泰语', native: 'ไทย' },
  { code: 'vi', name: '越南语', native: 'Tiếng Việt' },
  { code: 'it', name: '意大利语', native: 'Italiano' },
  { code: 'nl', name: '荷兰语', native: 'Nederlands' },
  { code: 'pl', name: '波兰语', native: 'Polski' },
  { code: 'tr', name: '土耳其语', native: 'Türkçe' },
  { code: 'uk', name: '乌克兰语', native: 'Українська' },
  { code: 'sv', name: '瑞典语', native: 'Svenska' },
  { code: 'da', name: '丹麦语', native: 'Dansk' },
  { code: 'fi', name: '芬兰语', native: 'Suomi' },
  { code: 'no', name: '挪威语', native: 'Norsk' },
  { code: 'cs', name: '捷克语', native: 'Čeština' },
  { code: 'hu', name: '匈牙利语', native: 'Magyar' },
  { code: 'ro', name: '罗马尼亚语', native: 'Română' },
  { code: 'el', name: '希腊语', native: 'Ελληνικά' },
  { code: 'he', name: '希伯来语', native: 'עברית' },
  { code: 'id', name: '印尼语', native: 'Bahasa Indonesia' },
  { code: 'ms', name: '马来语', native: 'Bahasa Melayu' },
  { code: 'bn', name: '孟加拉语', native: 'বাংলা' },
  { code: 'fa', name: '波斯语', native: 'فارسی' },
  { code: 'sw', name: '斯瓦希里语', native: 'Kiswahili' },
  { code: 'tl', name: '菲律宾语', native: 'Filipino' }
];

// ============ 默认设置 ============

const DEFAULT_SETTINGS = {
  engine: 'deepseek',
  targetLang: 'zh-CN',
  sourceLang: 'auto',
  mode: 'immersion', // 'bilingual' | 'immersion'
  enabled: true,
  pageTranslationEnabled: true,
  selectionTranslationEnabled: true,
  commentTranslationEnabled: true,
  uiLanguage: 'zh-CN', // 'zh-CN' | 'en'
  modelSelections: {},
  bilingualStyle: 'below', // 'below' | 'side'
  fontSize: '14px',
  translationColor: '#2563eb'
};

// ============ Service Worker 生命周期 ============

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
    console.log('AI 智能翻译插件已安装');
  }
  await migrateLegacyApiKeys();
});

migrateLegacyApiKeys().catch(error => {
  console.warn('API Key 迁移失败:', error.message);
});

if (chrome.storage.local.setAccessLevel) {
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(error => {
    console.warn('本机密钥存储访问级别设置失败:', error.message);
  });
}

// ============ 消息处理 ============

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch(err => sendResponse({
    error: err.message,
    code: err.code || 'UNKNOWN_ERROR'
  }));
  return true; // 保持消息通道开放以进行异步响应
});

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  handleExternalMessage(message, sender).then(sendResponse).catch(err => sendResponse({
    success: false,
    error: err.message,
    code: err.code || 'UNKNOWN_ERROR'
  }));
  return true;
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'translate':
      return await withTranslationRequest(message, sender, signal => handleTranslate(message, signal));
    case 'translateBatch':
      return await withTranslationRequest(message, sender, signal => handleTranslateBatch(message, signal));
    case 'cancelTranslation': {
      const key = getTranslationRequestKey(message, sender);
      activeTranslationRequests.get(key)?.abort();
      return { success: true };
    }
    case 'getSettings':
      return await getSettings();
    case 'clearTranslationCache':
      return await clearTranslationCache();
    case 'saveSettings':
      return await saveSettings(message.settings);
    case 'saveApiKey':
      return await saveApiKey(message.engineId, message.apiKey);
    case 'deleteApiKey':
      return await deleteApiKey(message.engineId);
    case 'saveCustomProvider':
      return await saveCustomProvider(message.provider);
    case 'deleteCustomProvider':
      return await deleteCustomProvider(message.engineId);
    case 'getAccessStatus':
      return await getAccessStatus();
    case 'beginAccess':
      return await beginAccess();
    case 'openRewardAd':
      return await openRewardAd();
    case 'redeemPoint':
      return await redeemPoint();
    case 'startPurchase':
      return await startPurchase(message.provider);
    case 'activateLifetimeLicense':
      return await activateLifetimeLicense(message.licenseKey);
    case 'updateActionStatus':
      return await updateActionStatus(message, sender.tab?.id);
    case 'getLanguages':
      return { languages: LANGUAGES };
    case 'getEngineInfo':
      return { engines: await getAllEngines(), protocols: getProtocolOptions() };
    case 'openOptions':
      chrome.runtime.openOptionsPage();
      return { success: true };
    default:
      return { error: '未知消息类型' };
  }
}

async function handleExternalMessage(message, sender) {
  if (message?.type !== 'grantReward') {
    throw new AppError('UNKNOWN_EXTERNAL_MESSAGE', '不支持的外部消息');
  }
  if (!isTrustedRewardSender(sender)) {
    throw new AppError('UNTRUSTED_REWARD_ORIGIN', '奖励页面来源不受信任');
  }
  return await grantReward(message.sessionId);
}

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

// ============ 体验时长与广告奖励 ============

async function getAccessStatus() {
  if (!ACCESS_CONTROL_ENABLED) {
    return {
      status: 'unrestricted',
      configurationLocked: false,
      lifetimeUnlocked: false,
      lifetimeLicense: null,
      trialStartedAt: null,
      accessUntil: null,
      remainingSeconds: null
    };
  }
  const state = await readAccessState();
  return buildAccessStatus(state, Date.now());
}

async function beginAccess() {
  if (!ACCESS_CONTROL_ENABLED) return await getAccessStatus();
  return await mutateAccessState((state, now) => {
    if (state.lifetimeLicense.active) return;

    if (!state.trialStartedAt) {
      state.trialStartedAt = now;
      state.accessUntil = now + TRIAL_DURATION_MS;
    }

    if (state.accessUntil <= now) {
      throw new AppError('ACCESS_EXPIRED', '体验已结束，请购买永久版继续使用');
    }
  });
}

async function requireTranslationAccess() {
  return await beginAccess();
}

async function openRewardAd() {
  ensureRewardFeatureEnabled();
  if (!REWARD_PAGE_URL) {
    throw new AppError('REWARD_PAGE_NOT_CONFIGURED', '奖励页面尚未配置，请先部署自己控制的 HTTPS 网站');
  }
  const access = await getAccessStatus();
  if (access.status === 'not_started') {
    throw new AppError('REWARD_NOT_AVAILABLE', '请先开始 2 小时全功能体验');
  }
  if (access.dailyRewards >= access.maxDailyRewards) {
    throw new AppError('DAILY_REWARD_LIMIT', '今天的广告奖励次数已用完，请明天再试');
  }

  const session = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    expiresAt: Date.now() + REWARD_SESSION_TTL_MS
  };
  await chrome.storage.local.set({ [REWARD_SESSION_KEY]: session });

  const settings = await getInternalSettings();
  const rewardUrl = new URL(REWARD_PAGE_URL);
  rewardUrl.searchParams.set('extensionId', chrome.runtime.id);
  rewardUrl.searchParams.set('session', session.id);
  rewardUrl.searchParams.set('lang', settings.uiLanguage === 'en' ? 'en' : 'zh-CN');
  rewardUrl.searchParams.set('rewardMinutes', String(REWARD_DURATION_MS / 60000));
  rewardUrl.searchParams.set('pointExpiryDays', String(POINT_EXPIRY_MS / 86400000));

  await chrome.tabs.create({ url: rewardUrl.toString() });
  return { success: true, expiresAt: session.expiresAt };
}

async function grantReward(sessionId) {
  ensureRewardFeatureEnabled();
  const data = await chrome.storage.local.get(REWARD_SESSION_KEY);
  const session = data[REWARD_SESSION_KEY];
  const now = Date.now();

  if (!session || session.id !== sessionId) {
    throw new AppError('INVALID_REWARD_SESSION', '奖励会话无效，请从扩展重新打开广告');
  }
  if (!Number.isFinite(session.expiresAt) || session.expiresAt <= now) {
    await chrome.storage.local.remove(REWARD_SESSION_KEY);
    throw new AppError('REWARD_SESSION_EXPIRED', '奖励会话已过期，请重新观看广告');
  }

  const result = await mutateAccessState((state, mutationNow) => {
    if (state.claimedSessionIds.includes(session.id)) {
      throw new AppError('REWARD_ALREADY_CLAIMED', '该广告奖励已经领取');
    }

    resetDailyRewardCounterIfNeeded(state, mutationNow);
    if (state.dailyRewardCount >= MAX_DAILY_REWARDS) {
      throw new AppError('DAILY_REWARD_LIMIT', '今天的广告奖励次数已用完，请明天再试');
    }

    const point = {
      id: crypto.randomUUID(),
      earnedAt: mutationNow,
      expiresAt: mutationNow + POINT_EXPIRY_MS
    };
    state.rewardPoints.push(point);
    state.totalPointsEarned += 1;
    state.dailyRewardCount += 1;
    state.lastRewardAt = mutationNow;
    state.claimedSessionIds = [...state.claimedSessionIds, session.id].slice(-20);

    return {
      rewardGranted: true,
      grantedPoints: 1,
      pointExpiresAt: point.expiresAt
    };
  });

  await chrome.storage.local.remove(REWARD_SESSION_KEY);
  return { success: true, ...result };
}

async function redeemPoint() {
  ensureRewardFeatureEnabled();
  return await mutateAccessState((state, now) => {
    if (!state.trialStartedAt) {
      throw new AppError('REWARD_NOT_AVAILABLE', '请先开始 2 小时全功能体验');
    }
    if (state.rewardPoints.length === 0) {
      throw new AppError('NO_AVAILABLE_POINTS', '没有可用积分，请先观看广告获取积分');
    }

    state.rewardPoints.sort((left, right) => left.expiresAt - right.expiresAt);
    const [redeemedPoint] = state.rewardPoints.splice(0, 1);
    state.accessUntil = Math.max(state.accessUntil || 0, now) + REWARD_DURATION_MS;
    state.totalPointsRedeemed += 1;
    state.lastPointRedeemedAt = now;

    return {
      pointRedeemed: true,
      redeemedPointId: redeemedPoint.id,
      grantedMinutes: REWARD_DURATION_MS / 60000
    };
  });
}

function ensureRewardFeatureEnabled() {
  if (!REWARD_FEATURE_ENABLED) {
    throw new AppError('REWARD_FEATURE_DISABLED', '积分与广告功能当前未启用');
  }
}

// ============ 永久买断与支付 ============

function getCommerceConfiguration() {
  const paymentApiOrigin = BUYOUT_FEATURE_ENABLED ? getPaymentApiOrigin() : '';
  return {
    accessControlEnabled: ACCESS_CONTROL_ENABLED,
    rewardEnabled: REWARD_FEATURE_ENABLED,
    buyoutEnabled: BUYOUT_FEATURE_ENABLED,
    purchaseConfigured: Boolean(paymentApiOrigin),
    paymentApiOrigin,
    productId: PURCHASE_PRODUCT_ID,
    priceLabel: PURCHASE_PRICE_LABEL,
    paymentMethods: [...SUPPORTED_PAYMENT_METHODS]
  };
}

function getPaymentApiOrigin() {
  if (!PAYMENT_API_BASE_URL) return '';
  try {
    const url = new URL(PAYMENT_API_BASE_URL);
    const localDevelopment = ['localhost', '127.0.0.1'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !localDevelopment) || url.username || url.password) return '';
    return url.origin;
  } catch {
    return '';
  }
}

async function startPurchase(provider) {
  ensureBuyoutConfigured();
  const normalizedProvider = String(provider || '').trim().toLowerCase();
  if (!SUPPORTED_PAYMENT_METHODS.has(normalizedProvider)) {
    throw new AppError('UNSUPPORTED_PAYMENT_METHOD', '不支持的支付方式');
  }

  const access = await getAccessStatus();
  if (access.lifetimeUnlocked) {
    throw new AppError('LIFETIME_ALREADY_ACTIVE', '当前设备已永久解锁');
  }

  const installationId = await getInstallationId();
  const response = await postCommerceJson('/v1/purchases/checkout', {
    provider: normalizedProvider,
    productId: PURCHASE_PRODUCT_ID,
    installationId,
    extensionId: chrome.runtime.id
  });
  const checkoutUrl = validateCheckoutUrl(response.checkoutUrl);

  await chrome.tabs.create({ url: checkoutUrl });
  return {
    success: true,
    provider: normalizedProvider,
    orderId: typeof response.orderId === 'string' ? response.orderId : '',
    checkoutOpened: true
  };
}

async function activateLifetimeLicense(licenseKey) {
  ensureBuyoutConfigured();
  const normalizedLicenseKey = String(licenseKey || '').trim();
  if (!normalizedLicenseKey || normalizedLicenseKey.length > 500) {
    throw new AppError('INVALID_LICENSE_KEY', '请输入有效的永久版授权码');
  }

  const installationId = await getInstallationId();
  const response = await postCommerceJson('/v1/licenses/activate', {
    licenseKey: normalizedLicenseKey,
    productId: PURCHASE_PRODUCT_ID,
    installationId,
    extensionId: chrome.runtime.id
  });
  if (response.valid !== true || !response.license || typeof response.license !== 'object') {
    throw new AppError('LICENSE_ACTIVATION_FAILED', response.message || '授权码无效或已失效');
  }

  const licenseId = String(response.license.id || '').trim();
  if (!licenseId) {
    throw new AppError('INVALID_LICENSE_RESPONSE', '支付后台未返回有效授权信息');
  }
  const provider = String(response.license.provider || '').trim().toLowerCase();
  const activatedAt = toSafeTimestamp(response.license.activatedAt) || Date.now();

  const access = await mutateAccessState((state) => {
    state.lifetimeLicense = {
      active: true,
      id: licenseId.slice(0, 200),
      provider: SUPPORTED_PAYMENT_METHODS.has(provider) ? provider : '',
      activatedAt
    };
    return { licenseActivated: true };
  });
  return { success: true, ...access };
}

function ensureBuyoutConfigured() {
  if (!BUYOUT_FEATURE_ENABLED) {
    throw new AppError('BUYOUT_FEATURE_DISABLED', '永久买断功能当前未启用');
  }
  if (!PAYMENT_API_BASE_URL) {
    throw new AppError('PURCHASE_NOT_CONFIGURED', '支付后台尚未配置');
  }
  if (!getPaymentApiOrigin()) {
    throw new AppError('INVALID_PAYMENT_API_URL', '支付后台地址配置无效');
  }
}

async function getInstallationId() {
  const data = await chrome.storage.local.get(INSTALLATION_ID_KEY);
  if (typeof data[INSTALLATION_ID_KEY] === 'string' && data[INSTALLATION_ID_KEY]) {
    return data[INSTALLATION_ID_KEY];
  }
  const installationId = crypto.randomUUID();
  await chrome.storage.local.set({ [INSTALLATION_ID_KEY]: installationId });
  return installationId;
}

async function postCommerceJson(path, body) {
  const baseUrl = new URL(PAYMENT_API_BASE_URL);
  if (baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(baseUrl.hostname)) {
    throw new AppError('INSECURE_PAYMENT_API', '支付后台必须使用 HTTPS');
  }
  const originPattern = `${baseUrl.origin}/*`;
  if (!(await chrome.permissions.contains({ origins: [originPattern] }))) {
    throw new AppError('PAYMENT_API_PERMISSION_DENIED', '未获得支付后台的访问权限');
  }

  const url = new URL(path.replace(/^\/+/, ''), `${baseUrl.toString().replace(/\/+$/, '')}/`);
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error'
    });
  } catch {
    throw new AppError('PAYMENT_API_UNAVAILABLE', '无法连接支付后台，请稍后重试');
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new AppError(
      typeof payload.code === 'string' ? payload.code : 'PAYMENT_API_ERROR',
      typeof payload.message === 'string' ? payload.message : '支付后台返回错误'
    );
  }
  return payload;
}

function validateCheckoutUrl(rawUrl) {
  let checkoutUrl;
  try {
    checkoutUrl = new URL(String(rawUrl || ''));
  } catch {
    throw new AppError('INVALID_CHECKOUT_URL', '支付后台未返回有效收银台地址');
  }
  if (checkoutUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(checkoutUrl.hostname)) {
    throw new AppError('INSECURE_CHECKOUT_URL', '收银台必须使用 HTTPS');
  }
  return checkoutUrl.toString();
}

async function readAccessState() {
  const data = await chrome.storage.local.get(ACCESS_STATE_KEY);
  return normalizeAccessState(data[ACCESS_STATE_KEY]);
}

function normalizeAccessState(rawState) {
  const state = rawState && typeof rawState === 'object' ? rawState : {};
  return {
    version: 3,
    trialStartedAt: toSafeTimestamp(state.trialStartedAt),
    accessUntil: toSafeTimestamp(state.accessUntil),
    totalPointsEarned: toSafeNonNegativeInteger(state.totalPointsEarned),
    totalPointsRedeemed: toSafeNonNegativeInteger(state.totalPointsRedeemed),
    lastPointRedeemedAt: toSafeTimestamp(state.lastPointRedeemedAt),
    rewardPoints: normalizeRewardPoints(state.rewardPoints),
    dailyRewardDate: typeof state.dailyRewardDate === 'string' ? state.dailyRewardDate : '',
    dailyRewardCount: toSafeNonNegativeInteger(state.dailyRewardCount),
    lastRewardAt: toSafeTimestamp(state.lastRewardAt),
    claimedSessionIds: Array.isArray(state.claimedSessionIds)
      ? state.claimedSessionIds.filter(id => typeof id === 'string').slice(-20)
      : [],
    lifetimeLicense: normalizeLifetimeLicense(state.lifetimeLicense)
  };
}

function normalizeLifetimeLicense(rawLicense) {
  const license = rawLicense && typeof rawLicense === 'object' ? rawLicense : {};
  return {
    active: license.active === true && typeof license.id === 'string' && Boolean(license.id),
    id: typeof license.id === 'string' ? license.id.slice(0, 200) : '',
    provider: SUPPORTED_PAYMENT_METHODS.has(license.provider) ? license.provider : '',
    activatedAt: toSafeTimestamp(license.activatedAt)
  };
}

function buildAccessStatus(state, now) {
  resetDailyRewardCounterIfNeeded(state, now);
  purgeExpiredPoints(state, now);
  const lifetimeUnlocked = state.lifetimeLicense.active;
  const notStarted = !state.trialStartedAt;
  const active = !notStarted && state.accessUntil > now;
  return {
    status: lifetimeUnlocked ? 'lifetime' : (notStarted ? 'not_started' : (active ? 'active' : 'expired')),
    configurationLocked: !lifetimeUnlocked && !notStarted && !active,
    lifetimeUnlocked,
    lifetimeLicense: lifetimeUnlocked ? { ...state.lifetimeLicense } : null,
    trialStartedAt: state.trialStartedAt || null,
    accessUntil: lifetimeUnlocked ? null : (state.accessUntil || null),
    remainingSeconds: lifetimeUnlocked
      ? null
      : (notStarted
        ? Math.floor(TRIAL_DURATION_MS / 1000)
        : Math.max(0, Math.ceil((state.accessUntil - now) / 1000))),
    trialMinutes: TRIAL_DURATION_MS / 60000,
    rewardMinutes: REWARD_DURATION_MS / 60000,
    pointExpiryDays: POINT_EXPIRY_MS / 86400000,
    pointBalance: state.rewardPoints.length,
    nextPointExpiryAt: state.rewardPoints[0]?.expiresAt || null,
    totalPointsEarned: state.totalPointsEarned,
    totalPointsRedeemed: state.totalPointsRedeemed,
    dailyRewards: state.dailyRewardCount,
    maxDailyRewards: MAX_DAILY_REWARDS
  };
}

function mutateAccessState(mutator) {
  const runMutation = async () => {
    const state = await readAccessState();
    const now = Date.now();
    resetDailyRewardCounterIfNeeded(state, now);
    purgeExpiredPoints(state, now);
    const extra = await mutator(state, now);
    await chrome.storage.local.set({ [ACCESS_STATE_KEY]: state });
    return { ...buildAccessStatus(state, now), ...(extra || {}) };
  };

  const result = accessMutationQueue.then(runMutation, runMutation);
  accessMutationQueue = result.catch(() => {});
  return result;
}

function resetDailyRewardCounterIfNeeded(state, now) {
  const dateKey = new Date(now).toISOString().slice(0, 10);
  if (state.dailyRewardDate !== dateKey) {
    state.dailyRewardDate = dateKey;
    state.dailyRewardCount = 0;
  }
}

function normalizeRewardPoints(rawPoints) {
  if (!Array.isArray(rawPoints)) return [];
  return rawPoints
    .filter(point => point && typeof point === 'object')
    .map(point => ({
      id: typeof point.id === 'string' ? point.id : '',
      earnedAt: toSafeTimestamp(point.earnedAt),
      expiresAt: toSafeTimestamp(point.expiresAt)
    }))
    .filter(point => point.id && point.earnedAt && point.expiresAt > point.earnedAt)
    .sort((left, right) => left.expiresAt - right.expiresAt);
}

function purgeExpiredPoints(state, now) {
  state.rewardPoints = state.rewardPoints.filter(point => point.expiresAt > now);
}

function isTrustedRewardSender(sender) {
  try {
    return TRUSTED_REWARD_ORIGINS.has(new URL(sender.url || '').origin);
  } catch {
    return false;
  }
}

function toSafeTimestamp(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function toSafeNonNegativeInteger(value) {
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

async function isModelConfigurationLocked() {
  return (await getAccessStatus()).configurationLocked;
}

function hasLockedModelChange(newSettings, currentSettings) {
  if (newSettings.engine !== undefined && newSettings.engine !== currentSettings.engine) {
    return true;
  }
  if (!newSettings.modelSelections || typeof newSettings.modelSelections !== 'object') {
    return false;
  }
  return Object.entries(newSettings.modelSelections).some(
    ([engineId, model]) => model !== currentSettings.modelSelections?.[engineId]
  );
}

function lockedModelConfigurationResponse() {
  return {
    success: false,
    code: 'ACCESS_EXPIRED',
    error: '体验已结束，模型配置已保留但暂时锁定。购买永久版后可立即恢复'
  };
}

// ============ 扩展图标状态 ============

async function updateActionStatus({ status, translatedCount }, tabId) {
  if (!tabId) return { success: false };

  const nextState = { status, translatedCount: translatedCount || 0 };
  actionStates.set(tabId, nextState);
  if (status !== 'translating') {
    stopActionAnimation(tabId);
  }

  // 按标签页串行更新，避免较早的“翻译中”在完成状态之后恢复动画。
  const previousUpdate = actionStatusUpdates.get(tabId) || Promise.resolve();
  const update = previousUpdate.catch(() => {}).then(async () => {
    if (actionStates.get(tabId) !== nextState) return;

    if (status === 'translating') {
      await Promise.all([
        chrome.action.setPopup({ tabId, popup: '' }),
        chrome.action.setTitle({ tabId, title: 'AI 智能翻译：翻译中，点击停止' })
      ]);
      if (actionStates.get(tabId) === nextState) {
        startActionAnimation(tabId);
      }
      return;
    }

    const badge = getBadgeInfo(status, translatedCount);
    await Promise.all([
      chrome.action.setPopup({ tabId, popup: ACTION_POPUP }),
      chrome.action.setBadgeText({ tabId, text: badge.text }),
      chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color }),
      chrome.action.setTitle({ tabId, title: badge.title })
    ]);
  });
  actionStatusUpdates.set(tabId, update);

  try {
    await update;
    return { success: true };
  } finally {
    if (actionStatusUpdates.get(tabId) === update) {
      actionStatusUpdates.delete(tabId);
    }
  }
}

function getBadgeInfo(status, translatedCount = 0) {
  switch (status) {
    case 'translating':
      return {
        text: '翻',
        color: '#f59e0b',
        title: 'AI 智能翻译：翻译中'
      };
    case 'translated':
      return {
        text: translatedCount > 0 ? String(Math.min(translatedCount, 99)) : '✓',
        color: '#16a34a',
        title: translatedCount > 0
          ? `AI 智能翻译：已翻译 ${translatedCount} 段`
          : 'AI 智能翻译：已翻译'
      };
    case 'stopped':
      return {
        text: '停',
        color: '#64748b',
        title: 'AI 智能翻译：已停止'
      };
    case 'error':
      return {
        text: '!',
        color: '#dc2626',
        title: 'AI 智能翻译：翻译失败'
      };
    default:
      return {
        text: '',
        color: '#64748b',
        title: 'AI 智能翻译'
      };
  }
}

function startActionAnimation(tabId) {
  if (actionAnimations.has(tabId) || actionStates.get(tabId)?.status !== 'translating') return;

  let frameIndex = 0;
  const applyFrame = () => {
    if (actionStates.get(tabId)?.status !== 'translating') {
      stopActionAnimation(tabId);
      return;
    }
    const frame = TRANSLATING_BADGE_FRAMES[frameIndex % TRANSLATING_BADGE_FRAMES.length];
    frameIndex++;
    chrome.action.setBadgeText({ tabId, text: frame.text }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: frame.color }).catch(() => {});
    chrome.action.setTitle({ tabId, title: 'AI 智能翻译：翻译中，点击停止' }).catch(() => {});
  };

  applyFrame();
  actionAnimations.set(tabId, setInterval(applyFrame, 500));
}

function stopActionAnimation(tabId) {
  const timer = actionAnimations.get(tabId);
  if (timer) {
    clearInterval(timer);
    actionAnimations.delete(tabId);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    updateActionStatus({ status: 'ready' }, tabId).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  stopActionAnimation(tabId);
  actionStates.delete(tabId);
  actionStatusUpdates.delete(tabId);
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;

  const state = actionStates.get(tab.id) || {};
  let isTranslating = state.status === 'translating';
  let translatedCount = state.translatedCount || 0;

  if (!isTranslating) {
    try {
      const tabStatus = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
      isTranslating = tabStatus?.isTranslating === true;
      translatedCount = tabStatus?.translatedCount || translatedCount;
    } catch (err) {
      isTranslating = false;
    }
  }

  if (!isTranslating) {
    await chrome.action.setPopup({ tabId: tab.id, popup: ACTION_POPUP });
    return;
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'stopTranslation' });
    await updateActionStatus({
      status: translatedCount > 0 ? 'stopped' : 'ready',
      translatedCount
    }, tab.id);
  } catch (err) {
    await updateActionStatus({ status: 'error' }, tab.id);
  }
});

// ============ 翻译处理 ============

function getTranslationRequestKey(message, sender) {
  if (typeof message.requestId !== 'string' || !message.requestId || message.requestId.length > 200) {
    return null;
  }
  // 取消仅作用于发起请求的页面 / 扩展页面，避免其他标签页误取消。
  return JSON.stringify([
    sender.id, sender.tab?.id, sender.frameId,
    sender.documentId || sender.url, message.requestId
  ]);
}

async function withTranslationRequest(message, sender, operation) {
  const key = getTranslationRequestKey(message, sender);
  const controller = new AbortController();
  if (key) activeTranslationRequests.set(key, controller);
  try {
    return await operation(controller.signal);
  } finally {
    if (key && activeTranslationRequests.get(key) === controller) {
      activeTranslationRequests.delete(key);
    }
  }
}

async function withTranslationActivity(operation) {
  // 只在有实际模型请求时维持后台活动，不能依赖图标动画维持 Service Worker。
  // 请求已有超时控制，成功、失败或超时后均清除此计时器；不产生模型请求。
  const activityTimer = setInterval(() => {
    chrome.runtime.getPlatformInfo().catch(() => {});
  }, 20000);
  try {
    return await operation();
  } finally {
    clearInterval(activityTimer);
  }
}

function getTranslationCacheContext(provider, model, target, source, apiKey, input) {
  // 整体哈希后才保存；更换服务地址、密钥、模型或翻译规则会使用独立缓存。
  return [
    TRANSLATION_PROMPT_VERSION, provider.id, provider.protocol, provider.endpoint,
    provider.authType, apiKey, model, target, source, input
  ];
}

async function handleTranslate({ text, engineId, targetLang, sourceLang, selection, bypassCache }, signal) {
  await requireTranslationAccess();
  const settings = await getInternalSettings();
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const provider = await getProviderById(engine);
  const secrets = await getProviderSecrets();
  const apiKey = secrets[engine] || '';
  const model = settings.modelSelections?.[engine] || provider?.defaultModel;

  if (!provider) {
    throw new Error(`未找到翻译服务: ${engine}`);
  }

  const timeoutMs = selection === true ? 25000 : 60000;
  const result = await withTranslationCache({
    context: getTranslationCacheContext(provider, model, target, source, apiKey, { text }),
    signal,
    timeoutMs,
    bypassCache: bypassCache === true
  }, sharedSignal => withTranslationActivity(() =>
    translateText(text, provider, target, source, apiKey, model, { signal: sharedSignal, timeoutMs })
  ));
  return { translation: result };
}

async function handleTranslateBatch({ texts, engineId, targetLang, sourceLang, bypassCache }, signal) {
  const settings = await getInternalSettings();
  if (settings.pageTranslationEnabled === false) {
    throw new AppError('PAGE_TRANSLATION_DISABLED', '整页翻译已关闭，请先打开整页翻译开关');
  }
  await requireTranslationAccess();
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const provider = await getProviderById(engine);
  const secrets = await getProviderSecrets();
  const apiKey = secrets[engine] || '';
  const model = settings.modelSelections?.[engine] || provider?.defaultModel;

  if (!provider) {
    throw new Error(`未找到翻译服务: ${engine}`);
  }

  const results = await withTranslationCache({
    context: getTranslationCacheContext(provider, model, target, source, apiKey, { texts }),
    signal,
    bypassCache: bypassCache === true
  }, sharedSignal => withTranslationActivity(() =>
    translateBatch(texts, provider, target, source, apiKey, model, { signal: sharedSignal })
  ));
  return { translations: results };
}

// ============ 设置管理 ============

async function getSettings() {
  const settings = await getInternalSettings();
  const access = await getAccessStatus();
  const providers = await getAllEngines();
  const secrets = await getProviderSecrets();
  const configuredProviderIds = providers
    .filter(provider => provider.requiresApiKey === false || Boolean(secrets[provider.id]))
    .map(provider => provider.id);
  const activeProvider = providers.find(provider => provider.id === settings.engine);
  const effectiveSettings = activeProvider
    ? settings
    : { ...settings, engine: DEFAULT_SETTINGS.engine };
  const effectiveProvider = activeProvider
    || providers.find(provider => provider.id === DEFAULT_SETTINGS.engine);

  return {
    ...effectiveSettings,
    access,
    commerce: getCommerceConfiguration(),
    configuredProviderIds,
    activeProviderConfigured: effectiveProvider
      ? effectiveProvider.requiresApiKey === false || configuredProviderIds.includes(effectiveProvider.id)
      : false
  };
}

async function getInternalSettings() {
  await migrateLegacyApiKeys();
  const data = await chrome.storage.sync.get('settings');
  const storedSettings = data.settings || {};
  const modelSelections = {
    ...DEFAULT_SETTINGS.modelSelections,
    ...(storedSettings.modelSelections || {})
  };
  // 官方已停用这两个旧名称；读取旧配置时使用当前 V4 Flash（请求层关闭思考）。
  if (['deepseek-chat', 'deepseek-reasoner'].includes(modelSelections.deepseek)) {
    modelSelections.deepseek = 'deepseek-v4-flash';
  }
  return {
    ...DEFAULT_SETTINGS,
    ...storedSettings,
    modelSelections
  };
}

async function saveSettings(newSettings = {}) {
  if (newSettings.apiKeys && typeof newSettings.apiKeys === 'object') {
    for (const [engineId, apiKey] of Object.entries(newSettings.apiKeys)) {
      if (apiKey) await saveApiKey(engineId, apiKey, false);
    }
  }

  const current = await getInternalSettings();
  const allowedKeys = [
    'engine', 'targetLang', 'sourceLang', 'mode', 'enabled',
    'pageTranslationEnabled', 'selectionTranslationEnabled', 'commentTranslationEnabled', 'uiLanguage', 'modelSelections',
    'bilingualStyle', 'fontSize', 'translationColor'
  ];
  const safeSettings = {};
  for (const key of allowedKeys) {
    if (newSettings[key] !== undefined) safeSettings[key] = newSettings[key];
  }

  const access = await getAccessStatus();
  if (access.status === 'expired' && hasLockedModelChange(safeSettings, current)) {
    return lockedModelConfigurationResponse();
  }

  if (safeSettings.engine && !(await getProviderById(safeSettings.engine))) {
    return { success: false, error: '选择的翻译服务不存在' };
  }
  if (safeSettings.uiLanguage && !['zh-CN', 'en'].includes(safeSettings.uiLanguage)) {
    return { success: false, error: '不支持的界面语言' };
  }
  if (
    safeSettings.pageTranslationEnabled !== undefined
    && typeof safeSettings.pageTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '整页翻译开关值无效' };
  }
  if (
    safeSettings.commentTranslationEnabled !== undefined
    && typeof safeSettings.commentTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '评论翻译开关值无效' };
  }
  if (
    safeSettings.selectionTranslationEnabled !== undefined
    && typeof safeSettings.selectionTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '划词翻译开关值无效' };
  }

  const merged = { ...current, ...safeSettings };
  if (safeSettings.pageTranslationEnabled === true && current.pageTranslationEnabled === false) {
    merged.enabled = true;
  }
  if (newSettings.modelSelections) {
    merged.modelSelections = { ...current.modelSelections, ...newSettings.modelSelections };
  }
  await chrome.storage.sync.set({ settings: merged });
  return { success: true, settings: await getSettings() };
}

async function saveApiKey(engineId, apiKey, includeSettings = true) {
  if (await isModelConfigurationLocked()) {
    return lockedModelConfigurationResponse();
  }
  if (!engineId) {
    return { success: false, error: '缺少服务 ID' };
  }

  const provider = await getProviderById(engineId);
  if (!provider) {
    return { success: false, error: '翻译服务不存在' };
  }

  const normalizedKey = String(apiKey || '').trim();
  if (!normalizedKey) {
    return { success: false, error: 'API Key 不能为空' };
  }

  const secrets = await getProviderSecrets();
  secrets[engineId] = normalizedKey;
  await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });
  return includeSettings
    ? { success: true, settings: await getSettings() }
    : { success: true };
}

async function deleteApiKey(engineId) {
  if (await isModelConfigurationLocked()) {
    return lockedModelConfigurationResponse();
  }
  if (!engineId) {
    return { success: false, error: '缺少引擎 ID' };
  }

  const secrets = await getProviderSecrets();
  delete secrets[engineId];
  await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });
  return { success: true, settings: await getSettings() };
}

// ============ 引擎信息 ============

async function getAllEngines() {
  const customProviders = await getCustomProviders();
  return getAllTranslators(customProviders);
}

async function getProviderById(engineId) {
  const providers = await getAllEngines();
  return providers.find(provider => provider.id === engineId) || null;
}

async function getCustomProviders() {
  const data = await chrome.storage.local.get(CUSTOM_PROVIDERS_KEY);
  return Array.isArray(data[CUSTOM_PROVIDERS_KEY]) ? data[CUSTOM_PROVIDERS_KEY] : [];
}

async function getProviderSecrets() {
  const data = await chrome.storage.local.get(PROVIDER_SECRETS_KEY);
  const secrets = data[PROVIDER_SECRETS_KEY];
  return secrets && typeof secrets === 'object' ? { ...secrets } : {};
}

function getProtocolOptions() {
  return Object.values(PROTOCOLS).map(protocol => ({
    id: protocol.id,
    name: protocol.name,
    defaultAuthType: protocol.defaultAuthType
  }));
}

async function saveCustomProvider(rawProvider = {}) {
  if (await isModelConfigurationLocked()) {
    return lockedModelConfigurationResponse();
  }
  const provider = validateCustomProvider(rawProvider);
  const originPattern = getEndpointOriginPattern(provider.endpoint);
  const hasPermission = await chrome.permissions.contains({ origins: [originPattern] });
  if (!hasPermission) {
    return { success: false, error: `尚未授权访问 ${originPattern}` };
  }

  const customProviders = await getCustomProviders();
  const existingIndex = customProviders.findIndex(item => item.id === provider.id);
  if (existingIndex >= 0) {
    customProviders[existingIndex] = provider;
  } else {
    customProviders.push(provider);
  }
  await chrome.storage.local.set({ [CUSTOM_PROVIDERS_KEY]: customProviders });

  const current = await getInternalSettings();
  await chrome.storage.sync.set({
    settings: {
      ...current,
      modelSelections: {
        ...current.modelSelections,
        [provider.id]: provider.defaultModel
      }
    }
  });

  return {
    success: true,
    provider,
    settings: await getSettings()
  };
}

async function deleteCustomProvider(engineId) {
  if (await isModelConfigurationLocked()) {
    return lockedModelConfigurationResponse();
  }
  const customProviders = await getCustomProviders();
  const provider = customProviders.find(item => item.id === engineId);
  if (!provider) {
    return { success: false, error: '只能删除用户自定义服务' };
  }

  await chrome.storage.local.set({
    [CUSTOM_PROVIDERS_KEY]: customProviders.filter(item => item.id !== engineId)
  });

  const secrets = await getProviderSecrets();
  delete secrets[engineId];
  await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });

  const current = await getInternalSettings();
  const modelSelections = { ...current.modelSelections };
  delete modelSelections[engineId];
  await chrome.storage.sync.set({
    settings: {
      ...current,
      engine: current.engine === engineId ? DEFAULT_SETTINGS.engine : current.engine,
      modelSelections
    }
  });

  return { success: true, settings: await getSettings() };
}

function validateCustomProvider(rawProvider) {
  const id = String(rawProvider.id || `custom-${crypto.randomUUID()}`).trim();
  const name = String(rawProvider.name || '').trim();
  const protocol = String(rawProvider.protocol || 'openai-compatible').trim();
  const endpoint = String(rawProvider.endpoint || '').trim();
  const defaultModel = String(rawProvider.defaultModel || '').trim();
  const authType = String(rawProvider.authType || PROTOCOLS[protocol]?.defaultAuthType || 'bearer');

  if (!/^custom-[a-zA-Z0-9_-]+$/.test(id)) throw new Error('自定义服务 ID 无效');
  if (!name || name.length > 50) throw new Error('服务名称长度应为 1-50 个字符');
  if (!PROTOCOLS[protocol]) throw new Error('不支持的 API 协议');
  if (!AUTH_TYPES.has(authType)) throw new Error('不支持的鉴权方式');
  if (!defaultModel || defaultModel.length > 120) throw new Error('模型 ID 长度应为 1-120 个字符');
  if (!endpoint || endpoint.length > 1000) throw new Error('API Endpoint 无效');

  getEndpointOriginPattern(endpoint);
  return normalizeProvider({
    id,
    name,
    icon: '🔌',
    protocol,
    endpoint,
    authType,
    models: [defaultModel],
    defaultModel,
    builtin: false
  });
}

function getEndpointOriginPattern(endpoint) {
  let url;
  try {
    url = new URL(String(endpoint).replaceAll('{model}', 'model'));
  } catch {
    throw new Error('API Endpoint 格式无效');
  }

  if (url.username || url.password) throw new Error('API Endpoint 不能包含账号或密码');
  const isLocalHttp = url.protocol === 'http:'
    && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('远程服务必须使用 HTTPS；HTTP 仅允许本机地址');
  }

  return `${url.protocol}//${url.hostname}/*`;
}

async function migrateLegacyApiKeys() {
  if (migrationCompleted) return;
  if (migrationPromise) return migrationPromise;

  migrationPromise = (async () => {
    const data = await chrome.storage.sync.get('settings');
    const storedSettings = data.settings || {};
    const legacyKeys = storedSettings.apiKeys;
    if (!legacyKeys || typeof legacyKeys !== 'object') {
      return;
    }

    const secrets = await getProviderSecrets();
    for (const [engineId, apiKey] of Object.entries(legacyKeys)) {
      if (apiKey && !secrets[engineId]) secrets[engineId] = apiKey;
    }
    if (Object.keys(legacyKeys).length > 0) {
      await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });
    }

    const cleanedSettings = { ...storedSettings };
    delete cleanedSettings.apiKeys;
    await chrome.storage.sync.set({ settings: cleanedSettings });
  })();

  try {
    await migrationPromise;
    migrationCompleted = true;
  } finally {
    migrationPromise = null;
  }
}

// ============ 快捷键处理 ============

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const settings = await getSettings();
  if (settings.pageTranslationEnabled === false) return;

  switch (command) {
    case 'toggle-translate':
      settings.enabled = !settings.enabled;
      await saveSettings({ enabled: settings.enabled });
      chrome.tabs.sendMessage(tab.id, {
        type: settings.enabled ? 'startTranslation' : 'restorePage'
      }).catch(() => {});
      break;

    case 'toggle-bilingual':
      settings.mode = settings.mode === 'bilingual' ? 'immersion' : 'bilingual';
      await saveSettings({ mode: settings.mode });
      chrome.tabs.sendMessage(tab.id, {
        type: 'changeMode',
        mode: settings.mode
      }).catch(() => {});
      break;
  }
});

console.log('AI 智能翻译 Background Service Worker 已启动');
