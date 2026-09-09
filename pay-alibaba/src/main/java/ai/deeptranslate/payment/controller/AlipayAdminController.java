package ai.deeptranslate.payment.controller;

import ai.deeptranslate.payment.service.AdminGuard;
import ai.deeptranslate.payment.service.AlipayPaymentService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;

@RestController
@RequestMapping("/v1/alipay")
public class AlipayAdminController {
    private final AlipayPaymentService paymentService;
    private final AdminGuard adminGuard;

    public AlipayAdminController(AlipayPaymentService paymentService, AdminGuard adminGuard) {
        this.paymentService = paymentService;
        this.adminGuard = adminGuard;
    }

    @GetMapping("/trades/{outTradeNo}")
    public AlipayPaymentService.TradeResult queryTrade(
        @PathVariable String outTradeNo,
        @RequestHeader(value = "X-Admin-Key", required = false) String adminKey
    ) {
        adminGuard.verify(adminKey);
        return paymentService.queryAndSync(outTradeNo);
    }

    @PostMapping("/refunds")
    public AlipayPaymentService.RefundResult refund(
        @Valid @RequestBody RefundRequest request,
        @RequestHeader(value = "X-Admin-Key", required = false) String adminKey
    ) {
        adminGuard.verify(adminKey);
        return paymentService.refund(request.outTradeNo(), request.refundAmount(), request.outRequestNo(), request.reason());
    }

    @GetMapping("/refunds/{outRequestNo}")
    public AlipayPaymentService.RefundQueryResult queryRefund(
        @PathVariable String outRequestNo,
        @RequestParam String outTradeNo,
        @RequestHeader(value = "X-Admin-Key", required = false) String adminKey
    ) {
        adminGuard.verify(adminKey);
        return paymentService.queryRefund(outTradeNo, outRequestNo);
    }

    @PostMapping("/trades/{outTradeNo}/close")
    public AlipayPaymentService.CloseResult close(
        @PathVariable String outTradeNo,
        @RequestHeader(value = "X-Admin-Key", required = false) String adminKey
    ) {
        adminGuard.verify(adminKey);
        return paymentService.close(outTradeNo);
    }

    public record RefundRequest(
        @NotBlank @Size(max = 64) String outTradeNo,
        @DecimalMin("0.01") @Digits(integer = 16, fraction = 2) BigDecimal refundAmount,
        @NotBlank @Size(max = 64) String outRequestNo,
        @Size(max = 256) String reason
    ) {
    }
}
