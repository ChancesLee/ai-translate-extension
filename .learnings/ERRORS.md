# Errors

Command failures and integration errors.

---

## [ERR-20260903-001] translation_message_channel

**Logged**: 2026-09-03T07:15:46Z
**Priority**: high
**Status**: in_progress
**Area**: backend

### Summary
用户截图显示翻译消息通道在收到异步响应前关闭；红色感叹号表示请求失败，不能当成括号语法错误。

### Error
`A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received`

### Context
- 当前内容脚本和后台监听器都已同步返回 true；不能以重复添加 return true 作为修复。
- 截图代码行号与当前磁盘内容不一致，存在旧页面脚本或历史错误的可能。
- 仅凭截图不能确认后台停止、扩展重载或页面导航中的具体原因。
- 官方文档说明长操作可能跨越 Service Worker 生命周期；只在实际请求期间维持活动并在 finally 清理。

### Suggested Fix
开始翻译命令立即确认，完成状态独立查询；仅在模型请求期间维持后台活动；断连给出明确恢复提示，不自动重发不确定是否已计费的请求。需获授权后验证后台空闲、超时、扩展重载和页面刷新路径。

### Metadata
- Reproducible: unknown
- Related Files: background/background.js, content/content.js
- See Also: LRN-20260903-001
- Reference: https://developer.chrome.com/docs/extensions/develop/migrate/to-service-workers#keep_a_service_worker_alive_until_a_long-running_operation_is_finished

---
