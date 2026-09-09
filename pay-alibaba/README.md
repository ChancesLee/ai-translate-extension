# pay-alibaba

浏览器扩展的支付宝 AI 网页应用收款后端，技术栈为 Java 17、Spring Boot、支付宝 Java SDK 与持久化 H2 数据库。

## 已实现接口

- `POST /v1/purchases/checkout`：按服务端固定价格创建永久版订单。
- `GET /checkout/{orderId}`：生成并提交 `alipay.trade.page.pay` 支付表单。
- `GET /payment/return`：验签同步回跳，并通过交易查询确认最终状态。
- `POST /callbacks/alipay`：支付宝表单通知验签、业务字段校验和持久化幂等。
- `POST /v1/licenses/activate`：支付成功后绑定设备并激活永久授权。
- `GET /v1/alipay/trades/{outTradeNo}`：交易查询。
- `POST /v1/alipay/refunds`：退款。
- `GET /v1/alipay/refunds/{outRequestNo}`：退款查询。
- `POST /v1/alipay/trades/{outTradeNo}/close`：关闭未支付交易。

交易查询、退款、退款查询和关单属于管理接口，必须配置 `APP_ADMIN_KEY` 并通过 `X-Admin-Key` 请求头调用。

## 沙箱配置

支付宝 Skill 已在项目根目录生成 `.alipay-sandbox.json`。服务端会直接读取 `appIds[0]` 中的 `appId`、Java PKCS#8 `appPrivateKey`、`alipayPublicKey` 和商家身份字段；该文件已加入 `.gitignore`。

默认沙箱金额为 `0.01` 元，默认回跳地址为 `http://localhost:8080/payment/return`。本地没有公网 HTTPS 通知地址时不会向支付宝传 `notify_url`，支付结果由交易查询确认。

## 生产配置

生产部署前至少配置：

```text
APP_PUBLIC_BASE_URL=https://你的支付域名
APP_LIFETIME_PRICE=正式价格
APP_LICENSE_SECRET=独立高强度随机密钥
APP_ADMIN_KEY=管理接口高强度随机密钥
ALIPAY_APP_ID=生产应用ID
ALIPAY_PRIVATE_KEY=Java PKCS#8应用私钥原文
ALIPAY_PUBLIC_KEY=支付宝公钥原文
ALIPAY_SELLER_ID=签约商家ID
ALIPAY_NOTIFY_URL=https://你的支付域名/callbacks/alipay
ALIPAY_GATEWAY=https://openapi.alipay.com/gateway.do
```

生产密钥只能放在服务器环境或密钥管理服务中，不能写入浏览器扩展、Git 仓库或聊天记录。生产环境还应把默认文件型 H2 切换为独立数据库，并配置备份、监控和 HTTPS。
