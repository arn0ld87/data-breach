import Foundation
import UniformTypeIdentifiers
import WebKit

/// Serves the built game from Contents/Resources/web under kernelbreach://game/.
/// A custom scheme (not file://) so ES modules load and localStorage keeps one stable origin.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "kernelbreach"

    private let root: URL = {
        if let override = ProcessInfo.processInfo.environment["KB_WEB_ROOT"] {
            return URL(fileURLWithPath: override, isDirectory: true).standardizedFileURL
        }
        return (Bundle.main.resourceURL ?? Bundle.main.bundleURL)
            .appendingPathComponent("web", isDirectory: true).standardizedFileURL
    }()

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        var path = url.path
        if path.isEmpty || path.hasSuffix("/") { path += "index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        // Never serve anything outside the web folder.
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            let response = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
            task.didReceive(response)
            task.didReceive(Data("Not found".utf8))
            return task.didFinish()
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        var headers = [
            "Content-Type": mime,
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-cache",
        ]
        var body = data
        var status = 200
        // Audio elements ask for byte ranges.
        if let range = task.request.value(forHTTPHeaderField: "Range"), let slice = Self.parse(range: range, length: data.count) {
            body = data.subdata(in: slice)
            status = 206
            headers["Content-Range"] = "bytes \(slice.lowerBound)-\(slice.upperBound - 1)/\(data.count)"
        }
        headers["Content-Length"] = String(body.count)
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}

    /// "bytes=0-99", "bytes=100-" or "bytes=-50" as a half-open range inside `length`.
    static func parse(range header: String, length: Int) -> Range<Int>? {
        guard length > 0, header.hasPrefix("bytes="), !header.contains(",") else { return nil }
        let parts = header.dropFirst(6).split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        if parts[0].isEmpty {
            guard let suffix = Int(parts[1]), suffix > 0 else { return nil }
            return max(0, length - suffix)..<length
        }
        guard let start = Int(parts[0]), start < length else { return nil }
        let end = parts[1].isEmpty ? length - 1 : min(Int(parts[1]) ?? length - 1, length - 1)
        guard end >= start else { return nil }
        return start..<(end + 1)
    }
}
