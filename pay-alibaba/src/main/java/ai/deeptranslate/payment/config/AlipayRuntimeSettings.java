package ai.deeptranslate.payment.config;

public record AlipayRuntimeSettings(
    String gateway,
    String appId,
    String appPrivateKey,
    String alipayPublicKey,
    String sellerId,
    String sellerEmail,
    String notifyUrl,
    String returnUrl,
    boolean sandbox
) {
}
