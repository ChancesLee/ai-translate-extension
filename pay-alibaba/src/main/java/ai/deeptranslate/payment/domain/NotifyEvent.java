package ai.deeptranslate.payment.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.Instant;

@Entity
@Table(name = "notify_events", uniqueConstraints = {
    @UniqueConstraint(name = "uk_notify_event_key", columnNames = "event_key")
})
public class NotifyEvent {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "event_key", nullable = false, length = 180)
    private String eventKey;

    @Column(name = "out_trade_no", nullable = false, length = 64)
    private String outTradeNo;

    @Column(name = "trade_no", length = 64)
    private String tradeNo;

    @Column(name = "trade_status", length = 40)
    private String tradeStatus;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected NotifyEvent() {
    }

    public NotifyEvent(String id, String eventKey, String outTradeNo, String tradeNo, String tradeStatus) {
        this.id = id;
        this.eventKey = eventKey;
        this.outTradeNo = outTradeNo;
        this.tradeNo = tradeNo;
        this.tradeStatus = tradeStatus;
        this.createdAt = Instant.now();
    }
}
