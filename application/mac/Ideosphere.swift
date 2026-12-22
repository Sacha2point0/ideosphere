import AppKit
import WebKit
import Security

let origin = "https://127.0.0.1:4317"
let home = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Ideosphere")
let startURL = URL(string: origin + "/#ateliers")!

final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    private let child = Process()
    private let log = Pipe()
    private let keychain = KeychainBridge()
    private let dictation = DictationBridge()
    private var ready = false
    private var stopping = false
    private var busy = false
    private var main: NSWindow!
    private var windows: [NSWindow] = []
    private var activity: NSObjectProtocol?
    private var pendingOutput = ""

    func applicationDidFinishLaunching(_ notification: Notification) {
        menus()
        main = makeWindow(NSSize(width: 1320, height: 860))
        let loader = NSStackView()
        loader.orientation = .vertical
        loader.spacing = 16
        let image = NSImageView(image: NSApp.applicationIconImage)
        image.imageScaling = .scaleProportionallyUpOrDown
        image.widthAnchor.constraint(equalToConstant: 94).isActive = true
        image.heightAnchor.constraint(equalToConstant: 94).isActive = true
        let text = NSTextField(labelWithString: "Ouverture des ateliers…")
        text.font = .systemFont(ofSize: 17, weight: .medium)
        let spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.startAnimation(nil)
        [image,text,spinner].forEach { loader.addArrangedSubview($0) }
        let parent = main.contentView!
        parent.addSubview(loader)
        loader.translatesAutoresizingMaskIntoConstraints = false
        loader.centerXAnchor.constraint(equalTo: parent.centerXAnchor).isActive = true
        loader.centerYAnchor.constraint(equalTo: parent.centerYAnchor).isActive = true
        main.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        let bundle = Bundle.main
        child.currentDirectoryURL = bundle.resourceURL!.appendingPathComponent("service")
        child.executableURL = bundle.executableURL!.deletingLastPathComponent().appendingPathComponent("node")
        child.arguments = ["dist/apps/api/mac-main.js"]
        child.environment = ["IDEOSPHERE_KEYCHAIN":"1", "HOME":FileManager.default.homeDirectoryForCurrentUser.path,
                             "PATH":"/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin",
                             "TMPDIR":NSTemporaryDirectory(),"LANG":"fr_FR.UTF-8"]
        child.standardOutput = keychain.requests
        child.standardInput = keychain.replies
        child.standardError = log
        log.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let bytes = handle.availableData
            if bytes.isEmpty {handle.readabilityHandler = nil;return}
            DispatchQueue.main.async {self?.received(String(decoding: bytes, as: UTF8.self))}
        }
        child.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self else {return}
                if self.stopping {NSApp.reply(toApplicationShouldTerminate: true)}
                else {self.failure()}
            }
        }
        do {try child.run(); keychain.start()} catch {failure()}
    }
    private func received(_ value: String) {
        pendingOutput = String((pendingOutput+value).suffix(4096))
        if pendingOutput.contains("IDEOSPHERE_BUSY") {busy = true}
        if !ready && pendingOutput.contains("IDEOSPHERE_READY") {
            ready = true
            activity = ProcessInfo.processInfo.beginActivity(options: [.idleSystemSleepDisabled, .userInitiated], reason: "Atelier Idéosphère sur ce Mac")
            let web = webView(in: main, configuration: WKWebViewConfiguration())
            web.load(URLRequest(url: startURL))
        }
    }
    private func failure() {
        let alert = NSAlert()
        alert.messageText = busy ? "Idéosphère est déjà en cours d’utilisation" : "Le serveur de l’atelier s’est arrêté"
        alert.informativeText = busy ? "Fermez l’autre serveur Idéosphère avant de relancer l’application. Les ateliers sont conservés." : "Vérifiez l’espace disponible et les droits du dossier Idéosphère, puis ouvrez à nouveau l’application."
        alert.runModal()
        NSApp.terminate(nil)
    }
    private func makeWindow(_ size: NSSize) -> NSWindow {
        let window = NSWindow(contentRect: NSRect(origin:.zero,size:size), styleMask:[.titled,.resizable,.closable,.miniaturizable],backing:.buffered,defer:false)
        window.title="Idéosphère"
        window.minSize=NSSize(width:370,height:480)
        window.setFrame(window.constrainFrameRect(window.frame,to:NSScreen.main),display:false)
        window.isReleasedWhenClosed=false
        window.delegate=self
        window.center()
        windows.append(window)
        return window
    }
    private func webView(in window:NSWindow, configuration:WKWebViewConfiguration) -> WKWebView {
        if window === main {
            configuration.userContentController.addScriptMessageHandler(dictation, contentWorld: .page, name: "ideosphereDictation")
        }
        let web = WKWebView(frame:window.contentView!.bounds,configuration:configuration)
        if window === main { dictation.host = web }
        web.navigationDelegate=self
        web.uiDelegate=self
        web.allowsBackForwardNavigationGestures=true
        web.autoresizingMask=[.width,.height]
        window.contentView=web
        window.makeFirstResponder(web)
        return web
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, webView.window === main, frame.securityOrigin.host == "127.0.0.1",
              frame.securityOrigin.port == 4317 else {completionHandler(nil); return}
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: main) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                 completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        // Trust only this app's local CA inside this view, never in the macOS keychain.
        let space=challenge.protectionSpace
        guard space.authenticationMethod==NSURLAuthenticationMethodServerTrust,
              space.host=="127.0.0.1",space.port==4317,let trust=space.serverTrust,
              let data=try? Data(contentsOf:home.appendingPathComponent("Certificats/127.0.0.1/root.cer")),
              let ca=SecCertificateCreateWithData(nil,data as CFData),
              SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, "127.0.0.1" as CFString))==errSecSuccess,
              SecTrustSetAnchorCertificates(trust,[ca] as CFArray)==errSecSuccess,
              SecTrustSetAnchorCertificatesOnly(trust,true)==errSecSuccess,
              SecTrustSetNetworkFetchAllowed(trust,false)==errSecSuccess,
              SecTrustEvaluateWithError(trust,nil) else {
            completionHandler(.cancelAuthenticationChallenge,nil);return
        }
        completionHandler(.useCredential,URLCredential(trust:trust))
    }
    func webView(_ webView:WKWebView, decidePolicyFor navigationAction:WKNavigationAction,
                 decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
        let u=navigationAction.request.url
        decisionHandler(u?.scheme=="https" && u?.host=="127.0.0.1" && u?.port==4317 ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,
                 for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {
        guard navigationAction.request.url?.absoluteString.hasPrefix(origin+"/?participer=")==true else{return nil}
        let win=makeWindow(NSSize(width:410,height:790))
        win.title="Idéosphère · Téléphone"
        let view=self.webView(in:win,configuration:configuration)
        win.makeKeyAndOrderFront(nil)
        return view
    }
    func webView(_ webView: WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void) {
        let a=NSAlert();a.messageText=message;a.addButton(withTitle:"Confirmer");a.addButton(withTitle:"Annuler")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){
        if (error as NSError).code == NSURLErrorCancelled || stopping {return}
        let a=NSAlert();a.messageText="Ouverture de l’atelier impossible";a.informativeText=error.localizedDescription
        a.addButton(withTitle:"Réessayer");a.addButton(withTitle:"Fermer")
        if a.runModal() == .alertFirstButtonReturn {webView.load(URLRequest(url:startURL))}
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if webView === dictation.host { dictation.cancel() }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === dictation.host { dictation.cancel() }
    }
    func windowWillClose(_ notification:Notification) {
        if (notification.object as? NSWindow) === main { dictation.cancel() }
        guard let w=notification.object as? NSWindow, w !== main else{return}
        windows.removeAll{$0===w}
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {
        main.makeKeyAndOrderFront(nil);return true
    }
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        if !child.isRunning {return .terminateNow}
        if stopping {return .terminateLater}
        if ready {
            let a=NSAlert()
            a.messageText="Quitter Idéosphère ?"
            a.informativeText="Une copie des ateliers sera enregistrée. Les téléphones seront déconnectés et le QR code sera désactivé."
            a.addButton(withTitle:"Quitter");a.addButton(withTitle:"Annuler")
            if a.runModal() != .alertFirstButtonReturn {return .terminateCancel}
        }
        dictation.cancel()
        stopping=true
        child.terminate()
        return .terminateLater
    }
    @objc func backups(){NSWorkspace.shared.open(home.appendingPathComponent("Sauvegardes"))}
    @objc func settings(){NSWorkspace.shared.open(home)}
    @objc func show(){main.makeKeyAndOrderFront(nil)}
    @objc func reload(){(NSApp.keyWindow?.contentView as? WKWebView)?.reload()}
    private func menus(){
        let bar=NSMenu()
        func menu(_ name:String)->NSMenu{
            let m=NSMenu(title:name);let item=NSMenuItem();bar.addItem(item);item.submenu=m;return m
        }
        let app=menu("Idéosphère")
        app.addItem(withTitle:"Afficher Idéosphère",action:#selector(show),keyEquivalent:"1").target=self
        app.addItem(withTitle:"Ouvrir les sauvegardes",action:#selector(backups),keyEquivalent:"").target=self
        app.addItem(withTitle:"Dossier de données",action:#selector(settings),keyEquivalent:"").target=self
        app.addItem(.separator())
        app.addItem(withTitle:"Quitter Idéosphère",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let edit=menu("Édition")
        for (name,cmd,key) in [("Annuler","undo:","z"),("Rétablir","redo:","Z"),("Couper","cut:","x"),("Copier","copy:","c"),("Coller","paste:","v"),("Tout sélectionner","selectAll:","a")]{
            edit.addItem(withTitle:name,action:NSSelectorFromString(cmd),keyEquivalent:key)
        }
        let view=menu("Présentation")
        view.addItem(withTitle:"Actualiser",action:#selector(reload),keyEquivalent:"r").target=self
        view.addItem(withTitle:"Plein écran",action:#selector(NSWindow.toggleFullScreen(_:)),keyEquivalent:"f").keyEquivalentModifierMask=[.control,.command]
        view.addItem(withTitle:"Fermer la fenêtre",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        NSApp.mainMenu=bar
    }
}
@main
struct Launcher {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = Desktop()
        app.setActivationPolicy(.regular)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
