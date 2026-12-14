import SwiftUI
import WebKit

/// Owns the web view that runs the game (the Vite build in Resources/web).
@Observable
final class GameController: NSObject, WKNavigationDelegate, WKUIDelegate {
    static let start = URL(string: "\(BundleSchemeHandler.scheme)://game/")!

    let webView: WKWebView
    @ObservationIgnored private var selfTest: SelfTest?
    @ObservationIgnored private var pointerLocked = false

    override init() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: BundleSchemeHandler.scheme)
        // Voice clips and the ambient synth start without a click of their own.
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.underPageBackgroundColor = .black
        webView.allowsMagnification = false
        #if DEBUG
        webView.isInspectable = true
        #endif
        if ProcessInfo.processInfo.environment["KB_SELFTEST"] == "1" {
            webView.isInspectable = true
            selfTest = SelfTest(webView: webView)
        }
        webView.load(URLRequest(url: Self.start))
    }

    func reload() {
        webView.load(URLRequest(url: Self.start))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        selfTest?.pageLoaded()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        selfTest?.fail("navigation failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        selfTest?.fail("page did not load: \(error.localizedDescription)")
    }

    // MARK: External links
    // The alex-schneider.dev credit opens in the default browser, never inside the game view.

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // MARK: Pointer lock (mouse look)
    // WKWebView grants the Pointer Lock API only when the UI delegate answers
    // these calls. They are not in the public headers, so this app is for
    // direct distribution, not the Mac App Store.

    @objc(_webViewDidRequestPointerLock:completionHandler:)
    func webViewDidRequestPointerLock(_ webView: WKWebView, completionHandler: @escaping (Bool) -> Void) {
        selfTest?.lockRequests += 1
        if !pointerLocked {
            pointerLocked = true
            CGAssociateMouseAndMouseCursorPosition(0)
            NSCursor.hide()
        }
        completionHandler(true)
    }

    @objc(_webViewDidLosePointerLock:)
    func webViewDidLosePointerLock(_ webView: WKWebView) {
        guard pointerLocked else { return }
        pointerLocked = false
        CGAssociateMouseAndMouseCursorPosition(1)
        NSCursor.unhide()
    }
}

struct GameView: NSViewRepresentable {
    let controller: GameController

    func makeNSView(context: Context) -> WKWebView { controller.webView }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
