package ai.deeptranslate.payment.repository;

import ai.deeptranslate.payment.domain.NotifyEvent;
import org.springframework.data.jpa.repository.JpaRepository;

public interface NotifyEventRepository extends JpaRepository<NotifyEvent, String> {
    boolean existsByEventKey(String eventKey);
}
