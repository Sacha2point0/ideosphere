import Foundation
import Security

// Only the embedded Node process can use these anonymous pipes. Nothing in
// this channel is forwarded to the launcher's diagnostic stream or WebKit.
final class KeychainBridge {
    let requests = Pipe()
    let replies = Pipe()
    private let service = "fr.worklab.ideosphere.api"
    private let labels = ["openai":"OpenAI", "gemini":"Gemini", "anthropic":"Anthropic",
                          "mistral":"Mistral", "kimi":"Kimi"]
    private struct Request: Decodable {
        let id: Int
        let operation: String
        let provider: String?
        let key: String?
    }
    private func query(_ id: String) -> [String:Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service, kSecAttrAccount as String: id,
         kSecAttrSynchronizable as String: false]
    }
    private func perform(_ request: Request) -> String? {
        if request.operation == "list" {
            var ids: [String] = []
            for id in labels.keys {
                var lookup = query(id)
                lookup[kSecReturnAttributes as String] = true
                let status = SecItemCopyMatching(lookup as CFDictionary, nil)
                if status == errSecSuccess { ids.append(id) }
                else if status != errSecItemNotFound { return nil }
            }
            return ids.joined(separator: ",")
        }
        guard let id = request.provider, let label = labels[id] else { return nil }
        var item = query(id)
        switch request.operation {
        case "read":
            item[kSecReturnData as String] = true
            var value: CFTypeRef?
            guard SecItemCopyMatching(item as CFDictionary, &value) == errSecSuccess,
                  let bytes = value as? Data else { return nil }
            return String(data: bytes, encoding: .utf8)
        case "save":
            guard let key = request.key, (1...2048).contains(key.utf8.count),
                  key.utf8.allSatisfy({ (33...126).contains($0) }) else { return nil }
            let update = [kSecValueData as String: Data(key.utf8)]
            var status = SecItemUpdate(item as CFDictionary, update as CFDictionary)
            if status == errSecItemNotFound {
                item[kSecAttrLabel as String] = "Idéosphère · " + label
                item[kSecValueData as String] = Data(key.utf8)
                status = SecItemAdd(item as CFDictionary, nil)
            }
            return status == errSecSuccess ? "ok" : nil
        case "forget":
            let status = SecItemDelete(item as CFDictionary)
            return status == errSecSuccess || status == errSecItemNotFound ? "ok" : nil
        default: return nil
        }
    }

    func start() {
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            var buffer = Data()
            let prefix = Data("KEYCHAIN ".utf8)
            while true {
                let bytes = requests.fileHandleForReading.availableData
                if bytes.isEmpty { return }
                buffer.append(bytes)
                while let end = buffer.firstIndex(of: 10) {
                    let line = buffer[..<end]
                    buffer.removeSubrange(...end)
                    guard line.starts(with: prefix),
                          let request = try? JSONDecoder().decode(Request.self, from: line.dropFirst(prefix.count))
                    else { continue }
                    var response: [String:Any] = ["id": request.id]
                    if let result = perform(request) { response["result"] = result }
                    guard var data = try? JSONSerialization.data(withJSONObject: response) else { continue }
                    data.append(10)
                    do { try replies.fileHandleForWriting.write(contentsOf: data) } catch { return }
                }
                if buffer.count > 16384 { buffer.removeAll() }
            }
        }
    }
}
