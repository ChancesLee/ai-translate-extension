/**
 * 部署前把 adUnitPath 替换为 Google Ad Manager 中创建的 Rewarded Web 广告单元。
 * 官方测试广告单元只用于开发验证，不产生收益。
 */
window.REWARD_AD_CONFIG = Object.freeze({
  adUnitPath: '/22639388115/rewarded_web_example',
  mode: 'test', // 正式广告配置完成后改为 'production'
  loadTimeoutMs: 15000
});
