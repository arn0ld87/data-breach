import AppKit
import WebKit

/// KB_SELFTEST=1: load the game, start it, click into the 3D view and report
/// what works as one JSON line on stdout. Exit code 0 when every check passes.
final class SelfTest {
    private let webView: WKWebView
    private var started = false
    var lockRequests = 0

    init(webView: WKWebView) {
        self.webView = webView
        Task {
            try? await Task.sleep(for: .seconds(40))
            self.fail("timeout")
        }
    }

    func fail(_ reason: String) -> Never {
        print("{\"ok\":false,\"error\":\"\(reason)\"}")
        exit(1)
    }

    func pageLoaded() {
        guard !started else { return }
        started = true
        Task { await run() }
    }

    private func js(_ source: String) async -> Any? {
        try? await webView.callAsyncJavaScript(source, arguments: [:], in: nil, contentWorld: .page)
    }

    private func click() {
        guard let window = webView.window else { return }
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
        // Right half, away from the HUD boxes on the left.
        let point = webView.convert(NSPoint(x: webView.bounds.width * 0.72, y: webView.bounds.midY), to: nil)
        let make = { (type: NSEvent.EventType) in
            NSEvent.mouseEvent(with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                               windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)
        }
        if let down = make(.leftMouseDown) { webView.mouseDown(with: down) }
        if let up = make(.leftMouseUp) { webView.mouseUp(with: up) }
    }

    private func run() async {
        _ = await js("""
            for (let i = 0; i < 100 && !window.__kb; i++) await new Promise(r => setTimeout(r, 100));
            window.__kbErrors = []; window.__kbDown = 0; window.__kbLockErr = 0;
            window.addEventListener('mousedown', () => window.__kbDown++, true);
            document.addEventListener('pointerlockerror', () => window.__kbLockErr++);
            window.addEventListener('error', e => window.__kbErrors.push(String(e.message)));
            localStorage.removeItem('kb-selftest');
            window.__kb.game.newGame();
            """)
        try? await Task.sleep(for: .seconds(2))
        click()
        try? await Task.sleep(for: .seconds(1.5))
        let result = await js("""
            const kb = window.__kb;
            const out = { booted: !!kb, errors: window.__kbErrors };
            const s = kb.game.debugState();
            out.mode = s.mode;
            out.webgl = !!document.querySelector('canvas');
            out.pointerLock = !!document.pointerLockElement;
            out.mouseDowns = window.__kbDown; out.lockErrors = window.__kbLockErr; out.lockApi = typeof document.body.requestPointerLock; out.hasFocus = document.hasFocus();
            document.exitPointerLock?.();
            localStorage.setItem('kb-selftest', '1');
            out.localStorage = localStorage.getItem('kb-selftest') === '1';
            localStorage.removeItem('kb-selftest');
            out.origin = location.origin;
            out.voiceClips = await fetch('voice/manifest.json').then(r => r.json()).then(l => l.length).catch(() => 0);
            out.audio = await new Promise(resolve => {
              const a = new Audio('voice/s1-radio-intro.mp3');
              a.volume = 0;
              a.addEventListener('playing', () => { a.pause(); resolve(true); }, { once: true });
              a.addEventListener('error', () => resolve(false), { once: true });
              a.play().catch(() => resolve(false));
              setTimeout(() => resolve(false), 5000);
            });
            out.alexScan = await kb.world.debug?.alexScan?.();
            await new Promise(resolve => setTimeout(resolve, 5000)); // let loading hitches settle before reading the frame rate
            const r = kb.world.debug?.stats?.();
            out.fps = r?.fps ?? null;
            return JSON.stringify(out);
            """) as? String
        guard let result, let data = result.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { fail("no result from page") }
        print(result)
        print("{\"nativeLockRequests\":\(lockRequests),\"appActive\":\(NSApp.isActive),\"keyWindow\":\(webView.window?.isKeyWindow ?? false),\"delegateResponds\":\((webView.uiDelegate as? NSObject)?.responds(to: NSSelectorFromString("_webViewDidRequestPointerLock:completionHandler:")) ?? false)}")
        let passed = ["booted", "webgl", "pointerLock", "localStorage", "audio"].allSatisfy { obj[$0] as? Bool == true }
            && (obj["errors"] as? [Any])?.isEmpty == true
        CGAssociateMouseAndMouseCursorPosition(1)
        exit(passed ? 0 : 1)
    }
}
