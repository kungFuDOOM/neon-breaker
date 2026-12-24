import Foundation
import UniformTypeIdentifiers
import WebKit

/// Serves the bundled Vite build from `nbapp://game/...` so ES modules, sprites,
/// and MP3s load offline without a local HTTP server.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
  static let scheme = "nbapp"
  static let host = "game"

  private let wwwRoot: URL
  private let lock = NSLock()
  private var stoppedTasks = Set<ObjectIdentifier>()

  init(wwwRoot: URL) {
    self.wwwRoot = wwwRoot.standardizedFileURL
    super.init()
  }

  func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
    let taskId = ObjectIdentifier(urlSchemeTask)
    lock.lock()
    stoppedTasks.remove(taskId)
    lock.unlock()

    guard let url = urlSchemeTask.request.url else {
      fail(urlSchemeTask, code: 400, message: "Missing URL")
      return
    }

    guard let fileURL = resolveFileURL(for: url) else {
      fail(urlSchemeTask, code: 403, message: "Blocked path")
      return
    }

    var isDirectory: ObjCBool = false
    guard FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDirectory),
          !isDirectory.boolValue
    else {
      fail(urlSchemeTask, code: 404, message: "Not found")
      return
    }

    do {
      let data = try Data(contentsOf: fileURL, options: [.mappedIfSafe])
      let mime = mimeType(for: fileURL)
      let rangeHeader = urlSchemeTask.request.value(forHTTPHeaderField: "Range")
      if let rangeHeader, let range = parseRange(rangeHeader, total: data.count) {
        let slice = data.subdata(in: range)
        var headers = commonHeaders(mime: mime, length: slice.count)
        headers["Content-Range"] = "bytes \(range.lowerBound)-\(range.upperBound - 1)/\(data.count)"
        headers["Accept-Ranges"] = "bytes"
        respond(urlSchemeTask, url: url, status: 206, headers: headers, body: slice)
      } else {
        var headers = commonHeaders(mime: mime, length: data.count)
        headers["Accept-Ranges"] = "bytes"
        respond(urlSchemeTask, url: url, status: 200, headers: headers, body: data)
      }
    } catch {
      fail(urlSchemeTask, code: 500, message: "Read failed")
    }
  }

  func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
    lock.lock()
    stoppedTasks.insert(ObjectIdentifier(urlSchemeTask))
    lock.unlock()
  }

  private func resolveFileURL(for url: URL) -> URL? {
    var path = url.path
    if path.isEmpty || path == "/" {
      path = "/index.html"
    }
    if path.hasSuffix("/") {
      path += "index.html"
    }
    let relative = String(path.drop(while: { $0 == "/" }))
    if relative.contains("..") {
      return nil
    }
    let fileURL = wwwRoot.appendingPathComponent(relative).standardizedFileURL
    let rootPath = wwwRoot.path.hasSuffix("/") ? wwwRoot.path : wwwRoot.path + "/"
    guard fileURL.path == wwwRoot.path || fileURL.path.hasPrefix(rootPath) else {
      return nil
    }
    return fileURL
  }

  private func mimeType(for fileURL: URL) -> String {
    let ext = fileURL.pathExtension.lowercased()
    switch ext {
    case "html", "htm":
      return "text/html; charset=utf-8"
    case "js", "mjs":
      return "text/javascript; charset=utf-8"
    case "css":
      return "text/css; charset=utf-8"
    case "json":
      return "application/json"
    case "png":
      return "image/png"
    case "jpg", "jpeg":
      return "image/jpeg"
    case "gif":
      return "image/gif"
    case "webp":
      return "image/webp"
    case "svg":
      return "image/svg+xml"
    case "mp3":
      return "audio/mpeg"
    case "wav":
      return "audio/wav"
    case "ogg":
      return "audio/ogg"
    case "mp4":
      return "video/mp4"
    case "woff":
      return "font/woff"
    case "woff2":
      return "font/woff2"
    case "ttf":
      return "font/ttf"
    case "wasm":
      return "application/wasm"
    case "ico":
      return "image/x-icon"
    case "txt":
      return "text/plain; charset=utf-8"
    default:
      if let type = UTType(filenameExtension: ext), let mime = type.preferredMIMEType {
        return mime
      }
      return "application/octet-stream"
    }
  }

  private func commonHeaders(mime: String, length: Int) -> [String: String] {
    [
      "Content-Type": mime,
      "Content-Length": String(length),
      "Cache-Control": "no-cache",
      "Access-Control-Allow-Origin": "*",
    ]
  }

  private func parseRange(_ header: String, total: Int) -> Range<Int>? {
    let trimmed = header.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard trimmed.hasPrefix("bytes="), total > 0 else { return nil }
    let spec = String(trimmed.dropFirst(6))
    let parts = spec.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
    guard parts.count == 2 else { return nil }

    if parts[0].isEmpty {
      guard let suffix = Int(parts[1]), suffix > 0 else { return nil }
      let start = max(0, total - suffix)
      return start..<total
    }

    guard let start = Int(parts[0]), start >= 0, start < total else { return nil }
    if parts[1].isEmpty {
      return start..<total
    }
    guard let endInclusive = Int(parts[1]), endInclusive >= start else { return nil }
    let end = min(total, endInclusive + 1)
    return start..<end
  }

  private func respond(
    _ task: WKURLSchemeTask,
    url: URL,
    status: Int,
    headers: [String: String],
    body: Data
  ) {
    guard !isStopped(task) else { return }
    guard let response = HTTPURLResponse(
      url: url,
      statusCode: status,
      httpVersion: "HTTP/1.1",
      headerFields: headers
    ) else {
      fail(task, code: 500, message: "Bad response")
      return
    }
    task.didReceive(response)
    if !body.isEmpty {
      task.didReceive(body)
    }
    guard !isStopped(task) else { return }
    task.didFinish()
  }

  private func fail(_ task: WKURLSchemeTask, code: Int, message: String) {
    guard !isStopped(task) else { return }
    let url = task.request.url ?? URL(string: "nbapp://game/")!
    let body = Data(message.utf8)
    if let response = HTTPURLResponse(
      url: url,
      statusCode: code,
      httpVersion: "HTTP/1.1",
      headerFields: [
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": String(body.count),
      ]
    ) {
      task.didReceive(response)
      task.didReceive(body)
      if !isStopped(task) {
        task.didFinish()
      }
    } else {
      task.didFailWithError(NSError(domain: "NeonBreaker", code: code))
    }
  }

  private func isStopped(_ task: WKURLSchemeTask) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return stoppedTasks.contains(ObjectIdentifier(task))
  }
}
