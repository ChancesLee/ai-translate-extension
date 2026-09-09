# Learnings

## [LRN-20260903-001] correction

**Logged**: 2026-09-03T06:14:18Z
**Priority**: high
**Status**: in_progress
**Area**: frontend

### Summary
静态差异检查不能证明模型翻译链路可用；省请求不能让正文被短标签错误拖住。

### Details
用户截图显示长正文仍为原文，短标签却被写成索要输入的聊天回复。代码中存在长短文本混批、格式错误后的整批串行重试、单片段错误停止后续批次及缺少译文有效性检查的问题。截图本身不能确定具体模型或真实请求耗时。

### Suggested Action
优先、独立请求长正文；限制短文本批次大小；按编号校验并保留有效结果；区分内容错误和请求错误；不缓存聊天回复；提供超时和部分失败提示。未获明确授权不运行测试，交付时明确静态检查与实际效果验证的区别。

### Metadata
- Source: user_feedback
- Related Files: content/content.js, lib/translators.js, popup/popup.js
- Tags: translation, batching, validation, regression
- Pattern-Key: harden.translation_result_validation
- Verification: 代码已调整，尚未运行离线或真实模型测试

---
