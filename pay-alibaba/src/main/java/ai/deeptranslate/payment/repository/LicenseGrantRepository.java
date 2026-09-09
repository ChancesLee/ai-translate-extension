package ai.deeptranslate.payment.repository;

import ai.deeptranslate.payment.domain.LicenseGrant;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface LicenseGrantRepository extends JpaRepository<LicenseGrant, String> {
    Optional<LicenseGrant> findByOrderId(String orderId);

    Optional<LicenseGrant> findByKeyId(String keyId);
}
