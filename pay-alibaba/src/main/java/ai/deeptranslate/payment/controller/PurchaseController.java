package ai.deeptranslate.payment.controller;

import ai.deeptranslate.payment.service.AlipayPaymentService;
import ai.deeptranslate.payment.service.LicenseService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1")
public class PurchaseController {
    private final AlipayPaymentService paymentService;
    private final LicenseService licenseService;

    public PurchaseController(AlipayPaymentService paymentService, LicenseService licenseService) {
        this.paymentService = paymentService;
        this.licenseService = licenseService;
    }

    @PostMapping("/purchases/checkout")
    public CheckoutResponse createCheckout(@Valid @RequestBody CheckoutRequest request) {
        AlipayPaymentService.CheckoutResult result = paymentService.createCheckout(
            request.provider(),
            request.productId(),
            request.installationId(),
            request.extensionId()
        );
        return new CheckoutResponse(result.orderId(), result.checkoutUrl());
    }

    @PostMapping("/licenses/activate")
    public ActivationResponse activate(@Valid @RequestBody ActivationRequest request) {
        LicenseService.ActivationResult result = licenseService.activate(
            request.licenseKey(),
            request.productId(),
            request.installationId(),
            request.extensionId()
        );
        return new ActivationResponse(true, new LicenseResponse(result.id(), result.provider(), result.activatedAt()));
    }

    public record CheckoutRequest(
        @NotBlank @Pattern(regexp = "alipay") String provider,
        @NotBlank @Size(max = 64) String productId,
        @NotBlank @Size(max = 128) String installationId,
        @NotBlank @Size(max = 128) String extensionId
    ) {
    }

    public record CheckoutResponse(String orderId, String checkoutUrl) {
    }

    public record ActivationRequest(
        @NotBlank @Size(max = 500) String licenseKey,
        @NotBlank @Size(max = 64) String productId,
        @NotBlank @Size(max = 128) String installationId,
        @NotBlank @Size(max = 128) String extensionId
    ) {
    }

    public record ActivationResponse(boolean valid, LicenseResponse license) {
    }

    public record LicenseResponse(String id, String provider, long activatedAt) {
    }
}
