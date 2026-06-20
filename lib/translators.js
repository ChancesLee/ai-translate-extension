/**
 * AI 翻译引擎统一接口
 * 支持：DeepSeek, OpenAI, Claude, Gemini
 */

const TRANSLATORS = {
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    icon: '🧠',
    models: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
    defaultModel: 'deepseek-v4-flash',
    baseURL: 'https://api.deepseek.com/v1/chat/completions',
    buildRequest(text, targetLang, sourceLang, model, apiKey) {
      const systemPrompt = sourceLang && sourceLang !== 'auto'
        ? `你是一个专业的翻译引擎。请将以下文本从 ${sourceLang} 翻译成 ${targetLang}。只返回翻译结果，不要添加任何解释。如果原文已经是 ${targetLang}，请直接返回原文。`
        : `你是一个专业的翻译引擎。请将以下文本翻译成 ${targetLang}。只返回翻译结果，不要添加任何解释。如果原文已经是 ${targetLang}，请直接返回原文。`;

      return {
        url: this.baseURL,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model || this.defaultModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text }
          ],
          temperature: 0.3,
          max_tokens: 4096
        })
      };
    },
    parseResponse(data) {
      return data?.choices?.[0]?.message?.content?.trim() || '';
    }
  },

  openai: {
    id: 'openai',
    name: 'OpenAI',
    icon: '🤖',
    models: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'o4-mini'],
    defaultModel: 'gpt-4o-mini',
    baseURL: 'https://api.openai.com/v1/chat/completions',
    buildRequest(text, targetLang, sourceLang, model, apiKey) {
      const systemPrompt = sourceLang && sourceLang !== 'auto'
        ? `You are a professional translation engine. Translate the following text from ${sourceLang} to ${targetLang}. Return only the translation result, without any explanations. If the text is already in ${targetLang}, return it as-is.`
        : `You are a professional translation engine. Translate the following text to ${targetLang}. Return only the translation result, without any explanations. If the text is already in ${targetLang}, return it as-is.`;

      return {
        url: this.baseURL,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model || this.defaultModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text }
          ],
          temperature: 0.3,
          max_tokens: 4096
        })
      };
    },
    parseResponse(data) {
      return data?.choices?.[0]?.message?.content?.trim() || '';
    }
  },

  claude: {
    id: 'claude',
    name: 'Claude',
    icon: '🧠',
    models: ['claude-sonnet-4-6', 'claude-haiku-4-5', 'claude-opus-4-8'],
    defaultModel: 'claude-haiku-4-5',
    baseURL: 'https://api.anthropic.com/v1/messages',
    buildRequest(text, targetLang, sourceLang, model, apiKey) {
      const systemPrompt = sourceLang && sourceLang !== 'auto'
        ? `You are a professional translation engine. Translate the following text from ${sourceLang} to ${targetLang}. Return only the translation result, without any explanations. If the text is already in ${targetLang}, return it as-is.`
        : `You are a professional translation engine. Translate the following text to ${targetLang}. Return only the translation result, without any explanations. If the text is already in ${targetLang}, return it as-is.`;

      return {
        url: this.baseURL,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: model || this.defaultModel,
          system: systemPrompt,
          messages: [
            { role: 'user', content: text }
          ],
          max_tokens: 4096,
          temperature: 0.3
        })
      };
    },
    parseResponse(data) {
      return data?.content?.[0]?.text?.trim() || '';
    }
  },

  gemini: {
    id: 'gemini',
    name: 'Gemini',
    icon: '✨',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    defaultModel: 'gemini-2.5-flash',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/models/',
    buildRequest(text, targetLang, sourceLang, model, apiKey) {
      const systemPrompt = sourceLang && sourceLang !== 'auto'
        ? `You are a professional translation engine. Translate the following text from ${sourceLang} to ${targetLang}. Return only the translation result, without any explanations. If the text is already in ${targetLang}, return it as-is.`
        : `You are a professional translation engine. Translate the following text to ${targetLang}. Return only the translation result, without any explanations. If the text is already in ${targetLang}, return it as-is.`;

      return {
        url: `${this.baseURL}${model || this.defaultModel}:generateContent?key=${apiKey}`,
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: systemPrompt }]
          },
          contents: [
            {
              parts: [{ text: text }]
            }
          ],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 4096
          }
        })
      };
    },
    parseResponse(data) {
      return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    }
  }
};

// 获取翻译器实例
function getTranslator(engineId) {
  return TRANSLATORS[engineId] || null;
}

// 获取所有支持的翻译器列表
function getAllTranslators() {
  return Object.values(TRANSLATORS).map(t => ({
    id: t.id,
    name: t.name,
    icon: t.icon,
    models: t.models,
    defaultModel: t.defaultModel
  }));
}

// 执行翻译请求
async function translateText(text, engineId, targetLang, sourceLang, apiKey, model) {
  const translator = getTranslator(engineId);
  if (!translator) {
    throw new Error(`不支持的翻译引擎: ${engineId}`);
  }

  if (!apiKey) {
    throw new Error(`请先配置 ${translator.name} 的 API Key`);
  }

  const request = translator.buildRequest(text, targetLang, sourceLang, model, apiKey);

  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body
    });

    if (!response.ok) {
      const errorText = await response.text();
      let errorMsg;
      try {
        const err = JSON.parse(errorText);
        errorMsg = err.error?.message || err.message || response.statusText;
      } catch {
        errorMsg = errorText || response.statusText;
      }
      throw new Error(`${translator.name} API 错误 (${response.status}): ${errorMsg}`);
    }

    const data = await response.json();
    const result = translator.parseResponse(data);

    if (!result) {
      throw new Error(`${translator.name} 返回了空的翻译结果`);
    }

    return result;
  } catch (error) {
    if (error.message.includes('API 错误') || error.message.includes('返回了空的')) {
      throw error;
    }
    throw new Error(`网络请求失败: ${error.message}`);
  }
}

// 批量翻译（用于优化多段文本翻译）
async function translateBatch(texts, engineId, targetLang, sourceLang, apiKey, model) {
  const translator = getTranslator(engineId);
  if (!translator) {
    throw new Error(`不支持的翻译引擎: ${engineId}`);
  }

  if (!apiKey) {
    throw new Error(`请先配置 ${translator.name} 的 API Key`);
  }

  // 将多个文本合并为一个请求
  const separator = '\n---SEPARATOR---\n';
  const combinedText = texts.map((t, i) => `[${i}] ${t}`).join(separator);

  const systemPrompt = sourceLang && sourceLang !== 'auto'
    ? `你是一个专业的翻译引擎。请将以下每段文本（以 [数字] 开头）从 ${sourceLang} 翻译成 ${targetLang}。保持 [数字] 标记不变，以 "${separator.trim()}" 分隔每段翻译结果。只返回翻译结果。`
    : `你是一个专业的翻译引擎。请将以下每段文本（以 [数字] 开头）翻译成 ${targetLang}。保持 [数字] 标记不变，以 "${separator.trim()}" 分隔每段翻译结果。只返回翻译结果。`;

  const request = translator.buildRequest(combinedText, targetLang, sourceLang, model, apiKey);
  // 修改 system prompt
  const body = JSON.parse(request.body);
  if (body.system) {
    body.system = systemPrompt;
  } else if (body.system_instruction) {
    body.system_instruction.parts[0].text = systemPrompt;
  } else if (body.messages) {
    body.messages[0].content = systemPrompt;
  }

  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`${translator.name} API 错误 (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    const result = translator.parseResponse(data);

    // 分割结果
    const parts = result.split(separator).map(s => s.replace(/^\[\d+\]\s*/, '').trim());
    return parts;
  } catch (error) {
    // 批量失败时回退到逐个翻译
    console.warn('批量翻译失败，回退到逐个翻译:', error.message);
    const results = [];
    for (const text of texts) {
      try {
        const r = await translateText(text, engineId, targetLang, sourceLang, apiKey, model);
        results.push(r);
      } catch (e) {
        results.push(text); // 失败时保留原文
      }
    }
    return results;
  }
}

// ES Module 导出（供 Service Worker 使用）
export { translateText, translateBatch, getTranslator, getAllTranslators, TRANSLATORS };
