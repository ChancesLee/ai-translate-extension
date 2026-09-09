package ai.deeptranslate.payment.config;

import com.alipay.api.AlipayClient;
import com.alipay.api.AlipayConfig;
import com.alipay.api.DefaultAlipayClient;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Configuration
@EnableConfigurationProperties(PaymentProperties.class)
public class AlipayConfiguration {
    private static final String SANDBOX_GATEWAY = "https://openapi-sandbox.dl.alipaydev.com/gateway.do";
    private static final String PRODUCTION_GATEWAY = "https://openapi.alipay.com/gateway.do";

    @Bean
    AlipayRuntimeSettings alipayRuntimeSettings(PaymentProperties properties, JsonMapper jsonMapper) throws IOException {
        Path sandboxPath = Path.of(properties.sandboxFile()).toAbsolutePath().normalize();
        boolean sandbox = Files.isRegularFile(sandboxPath);
        Map<String, Object> sandboxConfig = sandbox
            ? jsonMapper.readValue(sandboxPath.toFile(), new TypeReference<>() { })
            : Map.of();
        Map<String, Object> appConfig = sandbox ? firstAppConfig(sandboxConfig) : Map.of();

        String gateway = environmentOrDefault("ALIPAY_GATEWAY", sandbox ? SANDBOX_GATEWAY : PRODUCTION_GATEWAY);
        String appId = environmentOrMap("ALIPAY_APP_ID", appConfig, "appId");
        String privateKey = environmentOrMap("ALIPAY_PRIVATE_KEY", appConfig, "appPrivateKey");
        String alipayPublicKey = environmentOrMap("ALIPAY_PUBLIC_KEY", appConfig, "alipayPublicKey");
        String sellerId = environmentOrMap("ALIPAY_SELLER_ID", appConfig, "sellerId");
        if (sellerId == null) {
            sellerId = environmentOrMap("ALIPAY_SELLER_ID", appConfig, "pid");
        }
        String sellerEmail = environmentOrMap("ALIPAY_SELLER_EMAIL", appConfig, "sellerEmail");

        requireNonBlank("appId", appId);
        requireNonBlank("appPrivateKey", privateKey);
        requireNonBlank("alipayPublicKey", alipayPublicKey);

        String baseUrl = trimTrailingSlash(properties.publicBaseUrl());
        return new AlipayRuntimeSettings(
            gateway,
            appId,
            privateKey,
            alipayPublicKey,
            sellerId,
            sellerEmail,
            blankToNull(properties.notifyUrl()),
            baseUrl + "/payment/return",
            sandbox
        );
    }

    @Bean
    AlipayClient alipayClient(AlipayRuntimeSettings settings) throws Exception {
        AlipayConfig config = new AlipayConfig();
        config.setServerUrl(settings.gateway());
        config.setAppId(settings.appId());
        config.setPrivateKey(settings.appPrivateKey());
        config.setFormat("json");
        config.setAlipayPublicKey(settings.alipayPublicKey());
        config.setCharset("UTF-8");
        config.setSignType("RSA2");
        return new DefaultAlipayClient(config);
    }

    private static String environmentOrMap(String environmentName, Map<String, Object> values, String key) {
        String environmentValue = blankToNull(System.getenv(environmentName));
        if (environmentValue != null) {
            return environmentValue;
        }
        Object value = values.get(key);
        return value == null ? null : blankToNull(String.valueOf(value));
    }

    private static Map<String, Object> firstAppConfig(Map<String, Object> sandboxConfig) {
        Object appIds = sandboxConfig.get("appIds");
        if (!(appIds instanceof List<?> list) || list.isEmpty() || !(list.get(0) instanceof Map<?, ?> first)) {
            throw new IllegalStateException("Invalid Alipay sandbox configuration: appIds[0] is missing");
        }
        Map<String, Object> normalized = new LinkedHashMap<>();
        first.forEach((key, value) -> normalized.put(String.valueOf(key), value));
        return normalized;
    }

    private static String environmentOrDefault(String name, String fallback) {
        String value = blankToNull(System.getenv(name));
        return value == null ? fallback : value;
    }

    private static String trimTrailingSlash(String value) {
        String normalized = requireNonBlank("publicBaseUrl", value);
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private static String requireNonBlank(String name, String value) {
        String normalized = blankToNull(value);
        if (normalized == null) {
            throw new IllegalStateException("Missing Alipay configuration: " + name);
        }
        return normalized;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
