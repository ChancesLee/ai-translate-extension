package ai.deeptranslate.payment.service;

import ai.deeptranslate.payment.config.PaymentProperties;
import ai.deeptranslate.payment.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@Component
public class AdminGuard {
    private final String adminKey;

    public AdminGuard(PaymentProperties properties) {
        this.adminKey = properties.adminKey();
    }

    public void verify(String providedKey) {
        if (adminKey == null || adminKey.isBlank()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ADMIN_API_DISABLED", "管理接口尚未配置");
        }
        byte[] expected = adminKey.getBytes(StandardCharsets.UTF_8);
        byte[] actual = providedKey == null ? new byte[0] : providedKey.getBytes(StandardCharsets.UTF_8);
        if (!MessageDigest.isEqual(expected, actual)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "ADMIN_AUTH_FAILED", "管理凭据无效");
        }
    }
}
