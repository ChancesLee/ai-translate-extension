package ai.deeptranslate.payment.repository;

import ai.deeptranslate.payment.domain.PurchaseOrder;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface PurchaseOrderRepository extends JpaRepository<PurchaseOrder, String> {
    Optional<PurchaseOrder> findByOutTradeNo(String outTradeNo);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select purchaseOrder from PurchaseOrder purchaseOrder where purchaseOrder.outTradeNo = :outTradeNo")
    Optional<PurchaseOrder> findByOutTradeNoForUpdate(@Param("outTradeNo") String outTradeNo);
}
