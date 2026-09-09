package ai.deeptranslate.payment.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.Instant;

@Entity
@Table(name = "license_grants", uniqueConstraints = {
    @UniqueConstraint(name = "uk_license_order_id", columnNames = "order_id"),
    @UniqueConstraint(name = "uk_license_key_id", columnNames = "key_id")
})
public class LicenseGrant {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "order_id", nullable = false, length = 64)
    private String orderId;

    @Column(name = "key_id", nullable = false, length = 64)
    private String keyId;

    @Column(name = "installation_id", length = 128)
    private String installationId;

    @Column(name = "activated_at")
    private Instant activatedAt;

    @Column(nullable = false)
    private boolean revoked;

    protected LicenseGrant() {
    }

    public LicenseGrant(String id, String orderId, String keyId) {
        this.id = id;
        this.orderId = orderId;
        this.keyId = keyId;
    }

    public void activateFor(String requestedInstallationId) {
        if (revoked) {
            throw new IllegalStateException("License is revoked");
        }
        if (installationId != null && !installationId.equals(requestedInstallationId)) {
            throw new IllegalStateException("License is already bound to another installation");
        }
        if (installationId == null) {
            installationId = requestedInstallationId;
            activatedAt = Instant.now();
        }
    }

    public void revoke() {
        revoked = true;
    }

    public String getId() {
        return id;
    }

    public String getOrderId() {
        return orderId;
    }

    public String getKeyId() {
        return keyId;
    }

    public String getInstallationId() {
        return installationId;
    }

    public Instant getActivatedAt() {
        return activatedAt;
    }

    public boolean isRevoked() {
        return revoked;
    }
}
