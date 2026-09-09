package ai.deeptranslate.payment.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.math.BigDecimal;

@ConfigurationProperties(prefix = "app.payment")
public record PaymentProperties(
    String productId,
    String productName,
    BigDecimal price,
    String publicBaseUrl,
    String notifyUrl,
    String sandboxFile,
    String adminKey,
    String licenseSecret
) {
}
