import Foundation

actor TranslationCache {
    struct Summary {
        let count: Int
        let bytes: Int
    }

    private struct Entry: Codable {
        let translation: String
        var lastAccess: Date
    }

    private let maxEntries = 2500
    private let maxBytes = 2 * 1024 * 1024
    private let ttl: TimeInterval = 7 * 24 * 60 * 60
    private let file = URL.cachesDirectory
        .appendingPathComponent("XTranslate", isDirectory: true)
        .appendingPathComponent("translations.json")
    private var entries: [String: Entry] = [:]
    private var loaded = false
    private var generation = 0
    private var writeTask: Task<Void, Never>?

    func lookup(_ key: String) -> (translation: String?, generation: Int) {
        load()
        let now = Date()
        if let entry = entries[key] {
            if now.timeIntervalSince(entry.lastAccess) > ttl {
                entries.removeValue(forKey: key)
                return (nil, generation)
            }
            entries[key]?.lastAccess = now
            return (entry.translation, generation)
        }
        return (nil, generation)
    }

    func insert(_ translation: String, for key: String, generation: Int) {
        guard self.generation == generation, translation.utf8.count < maxBytes else { return }
        load()
        entries[key] = Entry(translation: translation, lastAccess: Date())
        trim()
        writeTask?.cancel()
        writeTask = Task {
            try? await Task.sleep(for: .milliseconds(350))
            if !Task.isCancelled { flush() }
        }
    }

    func summary() -> Summary {
        load()
        return Summary(count: entries.count, bytes: entries.isEmpty ? 0 : encoded()?.count ?? 0)
    }

    func clear() throws {
        if FileManager.default.fileExists(atPath: file.path) {
            try FileManager.default.removeItem(at: file)
        }
        generation += 1
        writeTask?.cancel()
        writeTask = nil
        loaded = true
        entries.removeAll()
    }

    func flush() {
        guard writeTask != nil else { return }
        writeTask?.cancel()
        writeTask = nil
        guard let data = encoded() else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            // A write failure leaves the in-memory cache available for this session.
        }
    }

    private func load() {
        guard !loaded else { return }
        loaded = true
        if let data = try? Data(contentsOf: file), data.count <= maxBytes,
           let saved = try? JSONDecoder().decode([String: Entry].self, from: data) {
            entries = saved
            trim()
        }
    }

    private func encoded() -> Data? {
        try? JSONEncoder().encode(entries)
    }

    private func trim() {
        let now = Date()
        entries = entries.filter { now.timeIntervalSince($0.value.lastAccess) <= ttl }
        let oldestFirst = entries.sorted { $0.value.lastAccess < $1.value.lastAccess }.map(\.key)
        let excess = max(0, entries.count - maxEntries)
        for key in oldestFirst.prefix(excess) { entries.removeValue(forKey: key) }
        var remaining = oldestFirst.dropFirst(excess)
        while let bytes = encoded()?.count, bytes > maxBytes, !remaining.isEmpty {
            let batch = max(1, remaining.count / 8)
            for key in remaining.prefix(batch) { entries.removeValue(forKey: key) }
            remaining = remaining.dropFirst(batch)
        }
    }
}
