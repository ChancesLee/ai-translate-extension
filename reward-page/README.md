# Google 激励广告奖励页

此目录需要部署到你自己控制的 HTTPS 域名，例如：

```text
https://你的域名/reward/
```

扩展会携带一次性 `session` 和当前扩展 ID 打开该页面。Google Ad Manager 触发
`rewardedSlotGranted` 后，页面通过 Chrome 的 external messaging 通知扩展。扩展发放
1 个有效期为 5 天的积分；用户使用积分后增加 30 分钟使用时长。

## 正式广告配置

1. 在 Google Ad Manager 创建 Web Rewarded 广告单元。
2. 打开 `reward-config.js`。
3. 将 `adUnitPath` 替换为正式广告单元路径。
4. 将 `mode` 改为 `production`。
5. 把整个目录部署到上述 HTTPS 地址。
6. 将扩展 `background/background.js` 中的 `REWARD_PAGE_URL` 改为正式地址。
7. 将正式网站来源加入 `manifest.json` 的 `externally_connectable.matches`。

默认广告单元 `/22639388115/rewarded_web_example` 来自 Google 官方示例，仅用于开发，
不会产生收益。

## 生产安全边界

当前扩展使用本机 `chrome.storage.local` 保存体验状态，并用短期一次性会话防止重复领取。
这能覆盖正常商店用户，但无法阻止用户清除扩展数据、重装扩展或主动篡改客户端。

正式上线前应把以下内容迁移到服务端：

- 体验开始时间与到期时间；
- 广告奖励会话和幂等记录；
- 每日奖励次数；
- 用户账号和积分流水。

Google Rewarded Web 当前不提供逐用户服务端验证，因此还需要频率限制和异常行为风控。
