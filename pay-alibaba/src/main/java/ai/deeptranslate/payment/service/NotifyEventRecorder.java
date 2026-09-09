package ai.deeptranslate.payment.service;

import ai.deeptranslate.payment.domain.NotifyEvent;
import ai.deeptranslate.payment.repository.NotifyEventRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotifyEventRecorder {
    private final NotifyEventRepository repository;

    public NotifyEventRecorder(NotifyEventRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public boolean alreadyRecorded(String eventKey) {
        return repository.existsByEventKey(eventKey);
    }

    @Transactional
    public void record(NotifyEvent event) {
        repository.save(event);
    }
}
