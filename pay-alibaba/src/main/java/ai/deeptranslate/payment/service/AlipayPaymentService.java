package ai.deeptranslate.payment.service;

import ai.deeptranslate.payment.config.AlipayRuntimeSettings;
import ai.deeptranslate.payment.config.PaymentProperties;
import ai.deeptranslate.payment.domain.NotifyEvent;
import ai.deeptranslate.payment.domain.PurchaseOrder;
import ai.deeptranslate.payment.domain.PurchaseStatus;
import ai.deeptranslate.payment.repository.PurchaseOrderRepository;
import ai.deeptranslate.payment.web.ApiException;
import com.alipay.api.AlipayApiException;
import com.alipay.api.AlipayClient;
import com.alipay.api.domain.AlipayTradeCloseModel;
import com.alipay.api.domain.AlipayTradeFastpayRefundQueryModel;
import com.alipay.api.domain.AlipayTradePagePayModel;
import com.alipay.api.domain.AlipayTradeQueryModel;
import com.alipay.api.domain.AlipayTradeRefundModel;
import com.alipay.api.internal.util.AlipaySignature;
import com.alipay.api.request.AlipayTradeCloseRequest;
import com.alipay.api.request.AlipayTradeFastpayRefundQueryRequest;
import com.alipay.api.request.AlipayTradePagePayRequest;
import com.alipay.api.request.AlipayTradeQueryRequest;
import com.alipay.api.request.AlipayTradeRefundRequest;
import com.alipay.api.response.AlipayTradeCloseResponse;
import com.alipay.api.response.AlipayTradeFastpayRefundQueryResponse;
import com.alipay.api.response.AlipayTradePagePayResponse;
import com.alipay.api.response.AlipayTradeQueryResponse;
import com.alipay.api.response.AlipayTradeRefundResponse;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

@Service
public class AlipayPaymentService {
    private static final String PROVIDER = "alipay";
    private static final String PRODUCT_CODE = "FAST_INSTANT_TRADE_PAY";
    private static final String CHARSET = "UTF-8";

    private final AlipayClient alipayClient;
    private final AlipayRuntimeSettings settings;
    private final PaymentProperties properties;
    private final PurchaseOrderRepository orderRepository;
    private final NotifyEventRecorder notifyEventRecorder;
    private final LicenseService licenseService;
    private final BigDecimal price;

    public AlipayPaymentService(
        AlipayClient alipayClient,
        AlipayRuntimeSettings settings,
        PaymentProperties properties,
        PurchaseOrderRepository orderRepository,
        NotifyEventRecorder notifyEventRecorder,
        LicenseService licenseService
    ) {
        this.alipayClient = alipayClient;
        this.settings = settings;
        this.properties = properties;
        this.orderRepository = orderRepository;
        this.notifyEventRecorder = notifyEventRecorder;
        this.licenseService = licenseService;
        this.price = validatePrice(properties.price());
    }

    @Transactional
    public CheckoutResult createCheckout(
        String provider,
        String productId,
        String installationId,
        String extensionId
    ) {
        if (!PROVIDER.equals(provider)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "UNSUPPORTED_PAYMENT_METHOD", "当前后台仅启用支付宝支付");
        }
        if (!properties.productId().equals(productId)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PRODUCT", "商品无效");
        }
        String id = "order_" + compactUuid();
        PurchaseOrder order = new PurchaseOrder(
            id,
            "DT" + compactUuid(),
            provider,
            productId,
            installationId,
            extensionId,
            price
        );
        orderRepository.save(order);
        String checkoutUrl = trimTrailingSlash(properties.publicBaseUrl()) + "/checkout/" + id;
        return new CheckoutResult(id, checkoutUrl);
    }

    @Transactional
    public String createPaymentForm(String orderId) {
        PurchaseOrder order = requireOrder(orderId);
        if (order.getStatus() == PurchaseStatus.PAID) {
            throw new ApiException(HttpStatus.CONFLICT, "ORDER_ALREADY_PAID", "订单已支付");
        }
        if (order.getStatus() == PurchaseStatus.CLOSED || order.getStatus() == PurchaseStatus.REFUNDED) {
            throw new ApiException(HttpStatus.CONFLICT, "ORDER_NOT_PAYABLE", "订单当前不可支付");
        }

        AlipayTradePagePayRequest request = new AlipayTradePagePayRequest();
        if (settings.notifyUrl() != null) {
            request.setNotifyUrl(settings.notifyUrl());
        }
        request.setReturnUrl(settings.returnUrl());

        AlipayTradePagePayModel model = new AlipayTradePagePayModel();
        model.setOutTradeNo(order.getOutTradeNo());
        model.setTotalAmount(order.getAmount().toPlainString());
        model.setSubject(properties.productName());
        model.setProductCode(PRODUCT_CODE);
        request.setBizModel(model);

        try {
            AlipayTradePagePayResponse response = alipayClient.pageExecute(request, "POST");
            String body = response.getBody();
            if (body == null || body.isBlank() || !body.contains("<form")) {
                throw alipayFailure("ALIPAY_CHECKOUT_FAILED", response.getSubCode(), response.getSubMsg());
            }
            order.markWaitingPayment();
            orderRepository.save(order);
            return body;
        } catch (AlipayApiException exception) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "ALIPAY_CHECKOUT_FAILED", "支付宝收银台创建失败", exception);
        }
    }

    @Transactional
    public TradeResult queryAndSync(String outTradeNo) {
        PurchaseOrder order = requireOrderByOutTradeNoForUpdate(outTradeNo);
        AlipayTradeQueryRequest request = new AlipayTradeQueryRequest();
        AlipayTradeQueryModel model = new AlipayTradeQueryModel();
        model.setOutTradeNo(outTradeNo);
        request.setBizModel(model);

        try {
            AlipayTradeQueryResponse response = alipayClient.execute(request);
            if (!response.isSuccess()) {
                throw alipayFailure("ALIPAY_QUERY_FAILED", response.getSubCode(), response.getSubMsg());
            }
            ensureResponseOrderMatches(order, response.getOutTradeNo(), response.getTotalAmount());
            String tradeStatus = response.getTradeStatus();
            if (isPaidStatus(tradeStatus)) {
                markPaid(order, response.getTradeNo());
            } else if ("TRADE_CLOSED".equals(tradeStatus)) {
                order.markClosed();
            }
            orderRepository.save(order);
            return new TradeResult(order.getOutTradeNo(), response.getTradeNo(), tradeStatus, order.getAmount(), isPaidStatus(tradeStatus));
        } catch (AlipayApiException exception) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "ALIPAY_QUERY_FAILED", "支付宝交易查询失败", exception);
        }
    }

    @Transactional
    public boolean handleNotify(Map<String, String> params) {
        if (!verifyNotify(params) || !settings.appId().equals(params.get("app_id"))) {
            return false;
        }
        PurchaseOrder order = orderRepository.findByOutTradeNoForUpdate(params.get("out_trade_no")).orElse(null);
        if (order == null || !notifyFieldsMatch(order, params)) {
            return false;
        }

        String eventKey = eventKey(params);
        if (notifyEventRecorder.alreadyRecorded(eventKey)) {
            return true;
        }
        NotifyEvent event = new NotifyEvent(
            "event_" + compactUuid(),
            eventKey,
            order.getOutTradeNo(),
            params.get("trade_no"),
            params.get("trade_status")
        );

        if (isPaidNotification(params)) {
            markPaid(order, params.get("trade_no"));
            orderRepository.save(order);
        }
        notifyEventRecorder.record(event);
        return true;
    }

    @Transactional
    public RefundResult refund(String outTradeNo, BigDecimal refundAmount, String outRequestNo, String reason) {
        PurchaseOrder order = requireOrderByOutTradeNoForUpdate(outTradeNo);
        BigDecimal normalizedAmount = validateRefundAmount(refundAmount, order.getAmount());

        AlipayTradeRefundRequest request = new AlipayTradeRefundRequest();
        AlipayTradeRefundModel model = new AlipayTradeRefundModel();
        model.setOutTradeNo(outTradeNo);
        model.setRefundAmount(normalizedAmount.toPlainString());
        model.setOutRequestNo(outRequestNo);
        if (!isBlank(reason)) {
            model.setRefundReason(reason.trim());
        }
        request.setBizModel(model);

        try {
            AlipayTradeRefundResponse response = alipayClient.execute(request);
            if (!response.isSuccess()) {
                throw alipayFailure("ALIPAY_REFUND_FAILED", response.getSubCode(), response.getSubMsg());
            }
            boolean fundChanged = "Y".equals(response.getFundChange());
            if (fundChanged && normalizedAmount.compareTo(order.getAmount()) == 0) {
                markFullyRefunded(order);
            }
            return new RefundResult(outTradeNo, outRequestNo, response.getFundChange(), response.getRefundFee(), fundChanged);
        } catch (AlipayApiException exception) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "ALIPAY_REFUND_FAILED", "支付宝退款请求失败", exception);
        }
    }

    @Transactional
    public RefundQueryResult queryRefund(String outTradeNo, String outRequestNo) {
        PurchaseOrder order = requireOrderByOutTradeNoForUpdate(outTradeNo);
        AlipayTradeFastpayRefundQueryRequest request = new AlipayTradeFastpayRefundQueryRequest();
        AlipayTradeFastpayRefundQueryModel model = new AlipayTradeFastpayRefundQueryModel();
        model.setOutTradeNo(outTradeNo);
        model.setOutRequestNo(outRequestNo);
        request.setBizModel(model);

        try {
            AlipayTradeFastpayRefundQueryResponse response = alipayClient.execute(request);
            if (!response.isSuccess()) {
                throw alipayFailure("ALIPAY_REFUND_QUERY_FAILED", response.getSubCode(), response.getSubMsg());
            }
            boolean refunded = "REFUND_SUCCESS".equals(response.getRefundStatus());
            if (refunded && amountMatches(order.getAmount(), response.getRefundAmount())) {
                markFullyRefunded(order);
            }
            return new RefundQueryResult(
                outTradeNo,
                outRequestNo,
                response.getRefundStatus(),
                response.getRefundAmount(),
                refunded
            );
        } catch (AlipayApiException exception) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "ALIPAY_REFUND_QUERY_FAILED", "支付宝退款查询失败", exception);
        }
    }

    @Transactional
    public CloseResult close(String outTradeNo) {
        PurchaseOrder order = requireOrderByOutTradeNoForUpdate(outTradeNo);
        AlipayTradeCloseRequest request = new AlipayTradeCloseRequest();
        AlipayTradeCloseModel model = new AlipayTradeCloseModel();
        model.setOutTradeNo(outTradeNo);
        request.setBizModel(model);

        try {
            AlipayTradeCloseResponse response = alipayClient.execute(request);
            if (!response.isSuccess()) {
                throw alipayFailure("ALIPAY_CLOSE_FAILED", response.getSubCode(), response.getSubMsg());
            }
            order.markClosed();
            orderRepository.save(order);
            return new CloseResult(outTradeNo, true);
        } catch (AlipayApiException exception) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "ALIPAY_CLOSE_FAILED", "支付宝交易关闭失败", exception);
        }
    }

    @Transactional(readOnly = true)
    public PurchaseOrder requireOrder(String orderId) {
        return orderRepository.findById(orderId)
            .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "订单不存在"));
    }

    @Transactional(readOnly = true)
    public PurchaseOrder requireOrderByOutTradeNoForView(String outTradeNo) {
        return requireOrderByOutTradeNo(outTradeNo);
    }

    @Transactional(readOnly = true)
    public String licenseKeyForOrder(PurchaseOrder order) {
        return licenseService.licenseKeyForOrder(order);
    }

    public boolean verifyReturn(Map<String, String> params) {
        return verifyNotify(params);
    }

    private boolean verifyNotify(Map<String, String> params) {
        try {
            return AlipaySignature.rsaCheckV1(params, settings.alipayPublicKey(), CHARSET, params.getOrDefault("sign_type", "RSA2"));
        } catch (AlipayApiException exception) {
            return false;
        }
    }

    private void markPaid(PurchaseOrder order, String tradeNo) {
        order.markPaid(tradeNo);
        licenseService.ensureLicense(order);
    }

    private void markFullyRefunded(PurchaseOrder order) {
        order.markRefunded();
        orderRepository.save(order);
        licenseService.revokeForOrder(order);
    }

    private boolean notifyFieldsMatch(PurchaseOrder order, Map<String, String> params) {
        if (!order.getOutTradeNo().equals(params.get("out_trade_no")) || !amountMatches(order.getAmount(), params.get("total_amount"))) {
            return false;
        }
        String sellerId = blankToNull(settings.sellerId());
        String sellerEmail = blankToNull(settings.sellerEmail());
        return (sellerId != null && sellerId.equals(params.get("seller_id")))
            || (sellerEmail != null && sellerEmail.equals(params.get("seller_email")));
    }

    private static boolean isPaidNotification(Map<String, String> params) {
        return isPaidStatus(params.get("trade_status"))
            && isBlank(params.get("out_biz_no"))
            && isBlank(params.get("gmt_refund"))
            && isBlank(params.get("refund_fee"));
    }

    private static boolean isPaidStatus(String status) {
        return "TRADE_SUCCESS".equals(status) || "TRADE_FINISHED".equals(status);
    }

    private static void ensureResponseOrderMatches(PurchaseOrder order, String outTradeNo, String totalAmount) {
        if (!order.getOutTradeNo().equals(outTradeNo) || !amountMatches(order.getAmount(), totalAmount)) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "ALIPAY_ORDER_MISMATCH", "支付宝订单信息与本地订单不一致");
        }
    }

    private PurchaseOrder requireOrderByOutTradeNo(String outTradeNo) {
        return orderRepository.findByOutTradeNo(outTradeNo)
            .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "订单不存在"));
    }

    private PurchaseOrder requireOrderByOutTradeNoForUpdate(String outTradeNo) {
        return orderRepository.findByOutTradeNoForUpdate(outTradeNo)
            .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "订单不存在"));
    }

    private static BigDecimal validatePrice(BigDecimal value) {
        if (value == null) {
            throw new IllegalStateException("APP_LIFETIME_PRICE is required");
        }
        BigDecimal normalized = value.setScale(2, RoundingMode.UNNECESSARY);
        if (normalized.compareTo(new BigDecimal("0.01")) < 0 || normalized.compareTo(new BigDecimal("100000000")) > 0) {
            throw new IllegalStateException("APP_LIFETIME_PRICE is outside the Alipay range");
        }
        return normalized;
    }

    private static BigDecimal validateRefundAmount(BigDecimal value, BigDecimal orderAmount) {
        if (value == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REFUND_AMOUNT", "退款金额不能为空");
        }
        try {
            BigDecimal normalized = value.setScale(2, RoundingMode.UNNECESSARY);
            if (normalized.signum() <= 0 || normalized.compareTo(orderAmount) > 0) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REFUND_AMOUNT", "退款金额无效");
            }
            return normalized;
        } catch (ArithmeticException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REFUND_AMOUNT", "退款金额必须精确到两位小数");
        }
    }

    private static boolean amountMatches(BigDecimal expected, String actual) {
        if (actual == null) {
            return false;
        }
        try {
            return expected.compareTo(new BigDecimal(actual)) == 0;
        } catch (NumberFormatException exception) {
            return false;
        }
    }

    private static String eventKey(Map<String, String> params) {
        String notifyId = blankToNull(params.get("notify_id"));
        if (notifyId != null) {
            return "notify:" + notifyId;
        }
        String source = String.join("|",
            safe(params.get("trade_no")),
            safe(params.get("out_trade_no")),
            safe(params.get("trade_status")),
            safe(params.get("gmt_payment")),
            safe(params.get("out_biz_no"))
        );
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(source.getBytes(StandardCharsets.UTF_8));
            return "derived:" + java.util.HexFormat.of().formatHex(digest);
        } catch (Exception exception) {
            throw new IllegalStateException("Unable to derive notify event key", exception);
        }
    }

    private static ApiException alipayFailure(String code, String subCode, String subMessage) {
        String message = "支付宝接口调用失败";
        if (!isBlank(subCode)) {
            message += "（" + subCode + "）";
        }
        if (!isBlank(subMessage)) {
            message += "：" + subMessage;
        }
        return new ApiException(HttpStatus.BAD_GATEWAY, code, message);
    }

    private static String compactUuid() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private static String trimTrailingSlash(String value) {
        String normalized = value == null ? "" : value.trim();
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private static String blankToNull(String value) {
        return isBlank(value) ? null : value.trim();
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static String safe(String value) {
        return value == null ? "" : value;
    }

    public record CheckoutResult(String orderId, String checkoutUrl) {
    }

    public record TradeResult(String outTradeNo, String tradeNo, String tradeStatus, BigDecimal totalAmount, boolean paid) {
    }

    public record RefundResult(String outTradeNo, String outRequestNo, String fundChange, String refundFee, boolean fundChanged) {
    }

    public record RefundQueryResult(String outTradeNo, String outRequestNo, String refundStatus, String refundAmount, boolean refunded) {
    }

    public record CloseResult(String outTradeNo, boolean closed) {
    }
}
