package ai.deeptranslate.payment.controller;

import ai.deeptranslate.payment.domain.PurchaseOrder;
import ai.deeptranslate.payment.domain.PurchaseStatus;
import ai.deeptranslate.payment.service.AlipayPaymentService;
import ai.deeptranslate.payment.web.HtmlPages;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

@RestController
public class CheckoutController {
    private final AlipayPaymentService paymentService;

    public CheckoutController(AlipayPaymentService paymentService) {
        this.paymentService = paymentService;
    }

    @GetMapping(value = "/checkout/{orderId}", produces = MediaType.TEXT_HTML_VALUE)
    public String checkout(@PathVariable String orderId) {
        PurchaseOrder order = paymentService.requireOrder(orderId);
        if (order.getStatus() == PurchaseStatus.PAID) {
            return HtmlPages.statusPage("支付已确认", "订单已支付，请复制授权码并返回扩展激活。", paymentService.licenseKeyForOrder(order));
        }
        return paymentService.createPaymentForm(orderId);
    }

    @GetMapping(value = "/payment/return", produces = MediaType.TEXT_HTML_VALUE)
    public String paymentReturn(@RequestParam Map<String, String> params) {
        if (params.isEmpty()) {
            return HtmlPages.statusPage("等待支付结果", "这里是支付宝同步回跳页，最终结果以异步通知或服务端查询为准。", null);
        }
        if (!paymentService.verifyReturn(params)) {
            return HtmlPages.statusPage("无法验证支付结果", "同步回跳验签失败，请返回扩展稍后重试，或联系支持人员查询订单。", null);
        }
        String outTradeNo = params.get("out_trade_no");
        AlipayPaymentService.TradeResult result = paymentService.queryAndSync(outTradeNo);
        if (!result.paid()) {
            return HtmlPages.statusPage("支付结果确认中", "当前交易状态：" + result.tradeStatus() + "。请稍后刷新订单页面。", null);
        }
        PurchaseOrder order = paymentService.requireOrderByOutTradeNoForView(outTradeNo);
        return HtmlPages.statusPage("支付成功", "支付宝交易已由服务端查询确认，请复制授权码并返回扩展激活。", paymentService.licenseKeyForOrder(order));
    }

    @PostMapping(
        value = "/callbacks/alipay",
        consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE,
        produces = MediaType.TEXT_PLAIN_VALUE
    )
    public String notify(HttpServletRequest request) {
        Map<String, String> params = collectFormParams(request);
        return paymentService.handleNotify(params) ? "success" : "fail";
    }

    private static Map<String, String> collectFormParams(HttpServletRequest request) {
        Map<String, String> params = new HashMap<>();
        request.getParameterMap().forEach((name, values) -> params.put(name, String.join(",", values)));
        return params;
    }
}
