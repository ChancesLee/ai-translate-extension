package ai.deeptranslate.payment.service;

import ai.deeptranslate.payment.config.AlipayRuntimeSettings;
import ai.deeptranslate.payment.config.PaymentProperties;
import ai.deeptranslate.payment.domain.LicenseGrant;
import ai.deeptranslate.payment.domain.PurchaseOrder;
import ai.deeptranslate.payment.domain.PurchaseStatus;
import ai.deeptranslate.payment.repository.LicenseGrantRepository;
import ai.deeptranslate.payment.repository.PurchaseOrderRepository;
import ai.deeptranslate.payment.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

@Service
public class LicenseService {
    private static final String PREFIX = "DTAI-";
    private final LicenseGrantRepository licenseRepository;
    private final PurchaseOrderRepository orderRepository;
    private final PaymentProperties properties;
    private final byte[] signingSecret;

    public LicenseService(
        LicenseGrantRepository licenseRepository,
        PurchaseOrderRepository orderRepository,
        PaymentProperties properties,
        AlipayRuntimeSettings alipaySettings
    ) {
        this.licenseRepository = licenseRepository;
        this.orderRepository = orderRepository;
        this.properties = properties;
        this.signingSecret = resolveSigningSecret(properties, alipaySettings);
    }

    @Transactional
    public LicenseGrant ensureLicense(PurchaseOrder order) {
        return licenseRepository.findByOrderId(order.getId()).orElseGet(() -> createLicense(order));
    }

    @Transactional(readOnly = true)
    public String licenseKeyForOrder(PurchaseOrder order) {
        LicenseGrant grant = licenseRepository.findByOrderId(order.getId())
            .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "LICENSE_NOT_READY", "授权尚未生成"));
        return encodeKey(grant.getKeyId());
    }

    @Transactional
    public void revokeForOrder(PurchaseOrder order) {
        licenseRepository.findByOrderId(order.getId()).ifPresent(grant -> {
            grant.revoke();
            licenseRepository.save(grant);
        });
    }

    @Transactional
    public ActivationResult activate(String licenseKey, String productId, String installationId, String extensionId) {
        if (!properties.productId().equals(productId)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PRODUCT", "商品无效");
        }
        String keyId = verifyAndExtractKeyId(licenseKey);
        LicenseGrant grant = licenseRepository.findByKeyId(keyId)
            .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "LICENSE_NOT_FOUND", "授权码无效或已失效"));
        PurchaseOrder order = orderRepository.findById(grant.getOrderId())
            .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "授权订单不存在"));
        if (order.getStatus() != PurchaseStatus.PAID || grant.isRevoked()) {
            throw new ApiException(HttpStatus.CONFLICT, "LICENSE_NOT_ACTIVE", "订单尚未支付或授权已撤销");
        }
        if (!order.getProductId().equals(productId) || !order.getExtensionId().equals(extensionId)) {
            throw new ApiException(HttpStatus.CONFLICT, "LICENSE_SCOPE_MISMATCH", "授权与当前产品或扩展不匹配");
        }
        try {
            grant.activateFor(installationId);
        } catch (IllegalStateException exception) {
            throw new ApiException(HttpStatus.CONFLICT, "LICENSE_DEVICE_LIMIT", exception.getMessage());
        }
        licenseRepository.save(grant);
        Instant activatedAt = grant.getActivatedAt() == null ? Instant.now() : grant.getActivatedAt();
        return new ActivationResult(grant.getId(), order.getProvider(), activatedAt.toEpochMilli());
    }

    private LicenseGrant createLicense(PurchaseOrder order) {
        LicenseGrant grant = new LicenseGrant(
            "lic_" + compactUuid(),
            order.getId(),
            compactUuid()
        );
        return licenseRepository.saveAndFlush(grant);
    }

    private String encodeKey(String keyId) {
        return PREFIX + keyId + "." + signature(keyId);
    }

    private String verifyAndExtractKeyId(String licenseKey) {
        if (licenseKey == null || !licenseKey.startsWith(PREFIX)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LICENSE_KEY", "授权码格式无效");
        }
        int separator = licenseKey.indexOf('.', PREFIX.length());
        if (separator < 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LICENSE_KEY", "授权码格式无效");
        }
        String keyId = licenseKey.substring(PREFIX.length(), separator);
        String providedSignature = licenseKey.substring(separator + 1);
        if (!keyId.matches("[a-f0-9]{32}") || !MessageDigest.isEqual(
            signature(keyId).getBytes(StandardCharsets.UTF_8),
            providedSignature.getBytes(StandardCharsets.UTF_8)
        )) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LICENSE_KEY", "授权码无效或已失效");
        }
        return keyId;
    }

    private String signature(String keyId) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingSecret, "HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(mac.doFinal(keyId.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Unable to sign license key", exception);
        }
    }

    private static byte[] resolveSigningSecret(PaymentProperties properties, AlipayRuntimeSettings settings) {
        if (properties.licenseSecret() != null && !properties.licenseSecret().isBlank()) {
            return properties.licenseSecret().getBytes(StandardCharsets.UTF_8);
        }
        if (!settings.sandbox()) {
            throw new IllegalStateException("APP_LICENSE_SECRET is required outside sandbox mode");
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return digest.digest((settings.appId() + ":" + settings.appPrivateKey() + ":sandbox-license")
                .getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Unable to initialize sandbox license secret", exception);
        }
    }

    private static String compactUuid() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    public record ActivationResult(String id, String provider, long activatedAt) {
    }
}
