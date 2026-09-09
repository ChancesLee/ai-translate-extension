package ai.deeptranslate.payment.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "purchase_orders", uniqueConstraints = {
    @UniqueConstraint(name = "uk_purchase_out_trade_no", columnNames = "out_trade_no")
})
public class PurchaseOrder {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "out_trade_no", nullable = false, length = 64)
    private String outTradeNo;

    @Column(nullable = false, length = 24)
    private String provider;

    @Column(name = "product_id", nullable = false, length = 64)
    private String productId;

    @Column(name = "installation_id", nullable = false, length = 128)
    private String installationId;

    @Column(name = "extension_id", nullable = false, length = 128)
    private String extensionId;

    @Column(nullable = false, precision = 18, scale = 2)
    private BigDecimal amount;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private PurchaseStatus status;

    @Column(name = "alipay_trade_no", length = 64)
    private String alipayTradeNo;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "paid_at")
    private Instant paidAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PurchaseOrder() {
    }

    public PurchaseOrder(
        String id,
        String outTradeNo,
        String provider,
        String productId,
        String installationId,
        String extensionId,
        BigDecimal amount
    ) {
        this.id = id;
        this.outTradeNo = outTradeNo;
        this.provider = provider;
        this.productId = productId;
        this.installationId = installationId;
        this.extensionId = extensionId;
        this.amount = amount;
        this.status = PurchaseStatus.CREATED;
        this.createdAt = Instant.now();
        this.updatedAt = this.createdAt;
    }

    public void markWaitingPayment() {
        if (status == PurchaseStatus.CREATED) {
            status = PurchaseStatus.WAITING_PAYMENT;
            updatedAt = Instant.now();
        }
    }

    public void markPaid(String tradeNo) {
        if (status == PurchaseStatus.PAID || status == PurchaseStatus.REFUNDED) {
            return;
        }
        status = PurchaseStatus.PAID;
        alipayTradeNo = tradeNo;
        paidAt = Instant.now();
        updatedAt = paidAt;
    }

    public void markClosed() {
        if (status != PurchaseStatus.PAID && status != PurchaseStatus.REFUNDED) {
            status = PurchaseStatus.CLOSED;
            updatedAt = Instant.now();
        }
    }

    public void markRefunded() {
        status = PurchaseStatus.REFUNDED;
        updatedAt = Instant.now();
    }

    public String getId() {
        return id;
    }

    public String getOutTradeNo() {
        return outTradeNo;
    }

    public String getProvider() {
        return provider;
    }

    public String getProductId() {
        return productId;
    }

    public String getInstallationId() {
        return installationId;
    }

    public String getExtensionId() {
        return extensionId;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public PurchaseStatus getStatus() {
        return status;
    }

    public String getAlipayTradeNo() {
        return alipayTradeNo;
    }

    public Instant getPaidAt() {
        return paidAt;
    }
}
