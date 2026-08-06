/**
 * AI 翻译协议适配层
 * 内置厂商和用户自定义服务共用同一套协议实现。
 */

const PROTOCOLS = {
  'openai-compatible': {
    id: 'openai-compatible',
    name: 'OpenAI 兼容接口',
    defaultAuthType: 'bearer',
    buildBody({ model, systemPrompt, text }) {
      return {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text }
        ],
        temperature: 0.3,
        max_tokens: 4096
      };
    },
    parseResponse(data) {
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === 'string') return content.trim();
      if (Array.isArray(content)) {
        return content.map(item => item?.text || '').join('').trim();
      }
      return typeof data?.choices?.[0]?.text === 'string'
        ? data.choices[0].text.trim()
        : (typeof data?.output_text === 'string' ? data.output_text.trim() : '');
    }
  },

  'anthropic-messages': {
    id: 'anthropic-messages',
    name: 'Anthropic Messages',
    defaultAuthType: 'x-api-key',
    defaultHeaders: { 'anthropic-version': '2023-06-01' },
    buildBody({ model, systemPrompt, text }) {
      return {
        model,
        system: systemPrompt,
        messages: [{ role: 'user', content: text }],
        max_tokens: 4096,
        temperature: 0.3
      };
    },
    parseResponse(data) {
      const content = Array.isArray(data?.content)
        ? data.content.find(item => item?.type === 'text' && item.text)
        : null;
      return content?.text?.trim() || '';
    }
  },

  'gemini-generate-content': {
    id: 'gemini-generate-content',
    name: 'Gemini GenerateContent',
    defaultAuthType: 'query-key',
    buildBody({ systemPrompt, text }) {
      return {
        system_instruction: {
          parts: [{ text: systemPrompt }]
        },
        contents: [
          {
            role: 'user',
            parts: [{ text }]
          }
        ],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 4096
        }
      };
    },
    parseResponse(data) {
      const parts = data?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) return '';
      return parts.map(part => part?.text || '').join('').trim();
    }
  }
};

const BUILTIN_PROVIDERS = {
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    iconPath: 'icons/providers/deepseek.png',
    protocol: 'openai-compatible',
    endpoint: 'https://api.deepseek.com/v1/chat/completions',
    authType: 'bearer',
    models: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
    defaultModel: 'deepseek-v4-flash',
    apiKeyURL: 'https://platform.deepseek.com/api_keys',
    builtin: true
  },

  openai: {
    id: 'openai',
    name: 'OpenAI',
    iconPath: 'icons/providers/openai.svg',
    protocol: 'openai-compatible',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    authType: 'bearer',
    models: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'o4-mini'],
    defaultModel: 'gpt-4o-mini',
    apiKeyURL: 'https://platform.openai.com/api-keys',
    builtin: true
  },

  claude: {
    id: 'claude',
    name: 'Claude',
    iconPath: 'icons/providers/claude.png',
    protocol: 'anthropic-messages',
    endpoint: 'https://api.anthropic.com/v1/messages',
    authType: 'x-api-key',
    models: ['claude-sonnet-4-6', 'claude-haiku-4-5', 'claude-opus-4-8'],
    defaultModel: 'claude-haiku-4-5',
    apiKeyURL: 'https://console.anthropic.com/keys',
    builtin: true
  },

  gemini: {
    id: 'gemini',
    name: 'Gemini',
    iconPath: 'icons/providers/gemini.png',
    protocol: 'gemini-generate-content',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    authType: 'query-key',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    defaultModel: 'gemini-2.5-flash',
    apiKeyURL: 'https://aistudio.google.com/apikey',
    builtin: true
  }
};

const AUTH_TYPES = new Set(['bearer', 'x-api-key', 'api-key', 'query-key', 'none']);

function normalizeProvider(provider) {
  if (!provider || typeof provider !== 'object') return null;

  const protocol = PROTOCOLS[provider.protocol] ? provider.protocol : 'openai-compatible';
  const models = Array.isArray(provider.models)
    ? provider.models.filter(model => typeof model === 'string' && model.trim()).map(model => model.trim())
    : [];
  const defaultModel = String(provider.defaultModel || models[0] || '').trim();
  const authType = AUTH_TYPES.has(provider.authType)
    ? provider.authType
    : PROTOCOLS[protocol].defaultAuthType;

  return {
    id: String(provider.id || '').trim(),
    name: String(provider.name || '').trim(),
    icon: String(provider.icon || '🔌'),
    iconPath: String(provider.iconPath || ''),
    protocol,
    endpoint: String(provider.endpoint || '').trim(),
    authType,
    models: models.length > 0 ? models : (defaultModel ? [defaultModel] : []),
    defaultModel,
    apiKeyURL: String(provider.apiKeyURL || ''),
    builtin: provider.builtin === true,
    requiresApiKey: authType !== 'none'
  };
}

function getTranslator(providerId, customProviders = []) {
  const provider = BUILTIN_PROVIDERS[providerId]
    || customProviders.find(item => item?.id === providerId);
  return normalizeProvider(provider);
}

function getAllTranslators(customProviders = []) {
  return [
    ...Object.values(BUILTIN_PROVIDERS),
    ...customProviders
  ].map(normalizeProvider).filter(Boolean);
}

function buildSystemPrompt(targetLang, sourceLang, batchSeparator = '') {
  if (batchSeparator) {
    const sourceInstruction = sourceLang && sourceLang !== 'auto'
      ? `从 ${sourceLang} 翻译成 ${targetLang}`
      : `翻译成 ${targetLang}`;
    return `你是一个专业的翻译引擎。请将以下每段以 [数字] 开头的文本${sourceInstruction}。保持 [数字] 标记不变，并以 "${batchSeparator}" 分隔每段结果。只返回翻译结果，不要添加解释。`;
  }

  const sourceInstruction = sourceLang && sourceLang !== 'auto'
    ? `from ${sourceLang} to ${targetLang}`
    : `to ${targetLang}`;
  return `You are a professional translation engine. Translate the following text ${sourceInstruction}. Return only the translation result, without explanations. If the text is already in ${targetLang}, return it as-is.`;
}

function buildRequest(provider, text, targetLang, sourceLang, apiKey, model, systemPromptOverride = '') {
  const protocol = PROTOCOLS[provider.protocol];
  if (!protocol) {
    throw new Error(`不支持的 API 协议: ${provider.protocol}`);
  }

  const selectedModel = String(model || provider.defaultModel || '').trim();
  if (!selectedModel) {
    throw new Error(`请先配置 ${provider.name} 的模型 ID`);
  }

  if (provider.requiresApiKey && !apiKey) {
    throw new Error(`请先配置 ${provider.name} 的 API Key`);
  }

  const endpoint = provider.endpoint.replaceAll('{model}', encodeURIComponent(selectedModel));
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`${provider.name} 的 API Endpoint 无效`);
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(protocol.defaultHeaders || {})
  };

  switch (provider.authType) {
    case 'bearer':
      headers.Authorization = `Bearer ${apiKey}`;
      break;
    case 'x-api-key':
      headers['x-api-key'] = apiKey;
      break;
    case 'api-key':
      headers['api-key'] = apiKey;
      break;
    case 'query-key':
      url.searchParams.set('key', apiKey);
      break;
    case 'none':
      break;
    default:
      throw new Error(`不支持的鉴权方式: ${provider.authType}`);
  }

  const systemPrompt = systemPromptOverride || buildSystemPrompt(targetLang, sourceLang);
  return {
    url: url.toString(),
    headers,
    body: JSON.stringify(protocol.buildBody({
      model: selectedModel,
      systemPrompt,
      text
    }))
  };
}

async function executeTranslation(text, provider, targetLang, sourceLang, apiKey, model, systemPromptOverride = '') {
  const request = buildRequest(
    provider,
    text,
    targetLang,
    sourceLang,
    apiKey,
    model,
    systemPromptOverride
  );

  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body
    });

    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = errorText || response.statusText;
      try {
        const errorData = JSON.parse(errorText);
        errorMessage = errorData.error?.message || errorData.message || errorMessage;
      } catch {
        // 非 JSON 错误响应直接使用原始文本。
      }
      throw new Error(`${provider.name} API 错误 (${response.status}): ${errorMessage}`);
    }

    const data = await response.json();
    const result = PROTOCOLS[provider.protocol].parseResponse(data);
    if (!result) {
      throw new Error(`${provider.name} 返回了空的翻译结果`);
    }
    return result;
  } catch (error) {
    if (error.message.includes('API 错误') || error.message.includes('返回了空的')) {
      throw error;
    }
    throw new Error(`网络请求失败: ${error.message}`);
  }
}

async function translateText(text, providerOrId, targetLang, sourceLang, apiKey, model) {
  const provider = typeof providerOrId === 'string'
    ? getTranslator(providerOrId)
    : normalizeProvider(providerOrId);

  if (!provider) {
    const providerName = typeof providerOrId === 'string' ? providerOrId : '';
    throw new Error(`不支持的翻译服务: ${providerName}`);
  }

  return executeTranslation(text, provider, targetLang, sourceLang, apiKey, model);
}

async function translateBatch(texts, providerOrId, targetLang, sourceLang, apiKey, model) {
  const provider = typeof providerOrId === 'string'
    ? getTranslator(providerOrId)
    : normalizeProvider(providerOrId);

  if (!provider) {
    const providerName = typeof providerOrId === 'string' ? providerOrId : '';
    throw new Error(`不支持的翻译服务: ${providerName}`);
  }

  const separator = '---SEPARATOR---';
  const combinedText = texts.map((text, index) => `[${index}] ${text}`).join(`\n${separator}\n`);
  const systemPrompt = buildSystemPrompt(targetLang, sourceLang, separator);

  try {
    const result = await executeTranslation(
      combinedText,
      provider,
      targetLang,
      sourceLang,
      apiKey,
      model,
      systemPrompt
    );
    const parts = result
      .split(separator)
      .map(part => part.replace(/^\s*\[\d+\]\s*/, '').trim());

    if (parts.length !== texts.length || parts.some(part => !part)) {
      throw new Error('批量翻译结果数量不匹配');
    }
    return parts;
  } catch (error) {
    console.warn('批量翻译失败，回退到逐个翻译:', error.message);
    const results = [];
    for (const text of texts) {
      try {
        results.push(await translateText(text, provider, targetLang, sourceLang, apiKey, model));
      } catch {
        results.push(text);
      }
    }
    return results;
  }
}

export {
  AUTH_TYPES,
  BUILTIN_PROVIDERS,
  PROTOCOLS,
  getAllTranslators,
  getTranslator,
  normalizeProvider,
  translateBatch,
  translateText
};
