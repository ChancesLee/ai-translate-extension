# 永久买断支付后台契约

## 结论

扩展已实现微信支付、支付宝和 PayPal 的入口、收银台跳转、授权码激活和永久权限状态。
真实收款、异步回调验签、订单入库和授权码签发必须在你自己控制的支付后台中完成。

不要把微信 APIv3 Key、商户私钥、支付宝应用私钥、PayPal Client Secret 写入扩展代码、
`manifest.json` 或 Git 仓库。

## 扩展端配置

编辑 `background/background.js` 顶部的公开配置：

```js
const PAYMENT_API_BASE_URL = 'https://pay.example.com/';
const PURCHASE_PRODUCT_ID = 'lifetime';
const PURCHASE_PRICE_LABEL = '¥XX / 永久版';
```

- `PAYMENT_API_BASE_URL` 必须为 HTTPS；开发时允许 `localhost` 和 `127.0.0.1`。
- `PURCHASE_PRICE_LABEL` 只用于界面展示。后台必须以 `productId` 查询真实价格，不能信任客户端传入的金额。
- 扩展会在用户点击支付或激活时，向浏览器请求访问该支付域名的权限。

## 公开 API

所有响应使用 `application/json`。错误响应使用非 2xx HTTP 状态：

```json
{
  "code": "ERROR_CODE",
  "message": "可显示给用户的错误信息"
}
```

### 1. 创建收银台

`POST /v1/purchases/checkout`

请求：

```json
{
  "provider": "wechat",
  "productId": "lifetime",
  "installationId": "扩展随机生成的安装 ID",
  "extensionId": "Chrome 扩展 ID"
}
```

`provider` 只能是 `wechat`、`alipay` 或 `paypal`。后台需要：

1. 校验产品、币种、金额和渠道，创建待支付订单。
2. 调用对应支付商的服务端 API。
3. 返回你自己的 HTTPS 收银台页面。微信 Native 支付可在该页面展示二维码；支付宝和
   PayPal 可从该页面继续跳转。

成功响应：

```json
{
  "orderId": "order_01...",
  "checkoutUrl": "https://pay.example.com/checkout/order_01..."
}
```

### 2. 激活永久授权

`POST /v1/licenses/activate`

请求：

```json
{
  "licenseKey": "XXXX-XXXX-XXXX",
  "productId": "lifetime",
  "installationId": "扩展安装 ID",
  "extensionId": "Chrome 扩展 ID"
}
```

后台必须检查授权码对应的订单已经由异步回调确认为“已支付”，并执行设备数、退款、
撤销和重复激活规则。不能因为浏览器跳转到“支付成功页”就发放权限。

成功响应：

```json
{
  "valid": true,
  "license": {
    "id": "lic_01...",
    "provider": "wechat",
    "activatedAt": 1785974400000
  }
}
```

## 支付渠道必需配置

### 微信支付

- 微信支付商户号和可使用的产品权限；
- 商户证书、商户私钥、APIv3 Key 和平台证书/平台公钥；
- 公网可访问的 HTTPS 支付通知地址；
- 回调签名验证、报文解密和订单幂等处理。

### 支付宝

- 支付宝开放平台应用和当面付/电脑网站支付等所需产品权限；
- App ID、应用私钥、支付宝公钥或证书；
- 公网 HTTPS 异步通知地址；
- 回调验签、订单号与金额复核、幂等处理。

### PayPal

- PayPal Business 账户和 REST App；
- Client ID 和 Client Secret（仅后台保存）；
- 服务端创建并 capture Order；
- Webhook 验签、金额与币种复核、幂等处理。

## 订单与授权最低安全要求

- 订单状态至少包括 `pending`、`paid`、`refunded`、`revoked`。
- 支付回调按“渠道交易号 + 商户订单号”幂等处理。
- 只有已验签、金额和币种匹配的 `paid` 订单才能签发授权码。
- 授权码应使用高强度随机值，数据库优先保存哈希，不记录明文。
- 对创建订单、回调和激活接口做限流、审计日志和异常告警。
- 退款或风控撤销后应阻止新设备激活。如果需要强制已激活设备失效，还需增加周期性
  授权校验或本地验签的短期授权凭证。

## 正式上线前还缺少

1. 买断价格、中国区与海外币种、退款和设备数政策。
2. 微信支付商户号、支付宝开放平台应用、PayPal Business/REST App。
3. 可运行 HTTPS 支付 API 和收银台的服务器、域名与证书。
4. 订单、支付回调、授权码和设备激活的数据库。
5. 隐私政策、用户协议、付费功能披露、退款说明和客服联系方式。
6. 在沙箱环境完成三渠道支付、重复回调、伪造回调、金额篡改、退款和重装激活验证。
