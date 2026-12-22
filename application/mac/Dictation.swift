import AppKit
import AVFoundation
import WebKit

// The facilitator's own window is the only web view that can request this microphone.
// A cancelled permission prompt must never start a later or abandoned recording.
@MainActor
final class DictationBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var host: WKWebView?
    private var current: String?
    private var recorder: AVAudioRecorder?
    private var folder: URL?
    private var expiry: Timer?

    func cancel() {
        expiry?.invalidate()
        expiry = nil
        current = nil
        recorder?.stop()
        recorder = nil
        if let folder { try? FileManager.default.removeItem(at: folder) }
        folder = nil
    }

    private func allowed(_ web: WKWebView?) -> Bool {
        guard let web, web === host, let url = web.url,
              url.scheme == "https", url.host == "127.0.0.1", url.port == 4317,
              web.window?.isVisible == true,
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return false }
        return items.contains { $0.name == "atelier" } && !items.contains { $0.name == "participer" }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let frame = message.frameInfo
        guard frame.isMainFrame, frame.securityOrigin.protocol == "https",
              frame.securityOrigin.host == "127.0.0.1", frame.securityOrigin.port == 4317,
              allowed(message.webView), let body = message.body as? [String:String],
              let action = body["action"], let id = body["id"], !id.isEmpty, id.count <= 64
        else { replyHandler(nil, "Accès au micro refusé."); return }

        if action == "start" {
            guard current == nil, host?.window?.isKeyWindow == true else {
                replyHandler(nil, "Revenez à la fenêtre de l’atelier et réessayez."); return
            }
            current = id
            AVCaptureDevice.requestAccess(for: .audio) { granted in
                DispatchQueue.main.async {
                    guard self.current == id else { replyHandler(nil, "Dictée annulée."); return }
                    guard granted, self.allowed(self.host) else {
                        self.cancel()
                        replyHandler(nil, "Autorisez Idéosphère dans Réglages Système → Confidentialité et sécurité → Microphone.")
                        return
                    }
                    do {
                        try self.begin()
                        replyHandler(true, nil)
                    } catch {
                        self.cancel()
                        replyHandler(nil, "Micro indisponible. Vérifiez l’entrée choisie dans Réglages Système → Son.")
                    }
                }
            }
            return
        }
        guard current == id else { replyHandler(nil, "La prise est terminée. Réessayez."); return }
        if action == "cancel" { cancel(); replyHandler(true,nil); return }
        guard let recorder else { replyHandler(nil, "Le micro est en cours d’ouverture."); return }
        switch action {
        case "level":
            recorder.updateMeters()
            replyHandler(Double(recorder.averagePower(forChannel: 0)), nil)
        case "stop":
            defer { cancel() }
            recorder.stop()
            guard let bytes = try? Data(contentsOf: recorder.url), bytes.count > 4096,
                  bytes.count <= 2200000 else {
                replyHandler(nil, "Prise trop courte ou interrompue. Réessayez."); return
            }
            replyHandler(bytes.base64EncodedString(),nil)
        default:
            replyHandler(nil, "Commande inconnue.")
        }
    }

    private func begin() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700])
        folder = dir
        let recording = try AVAudioRecorder(url: dir.appendingPathComponent("dictee.wav"), settings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000.0,
            AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false
        ])
        recording.isMeteringEnabled = true
        recorder = recording
        guard recording.record(forDuration: 62) else { throw CocoaError(.fileWriteUnknown) }
        expiry = Timer.scheduledTimer(withTimeInterval: 75, repeats: false) { [weak self] _ in
            DispatchQueue.main.async { self?.cancel() }
        }
    }
}
