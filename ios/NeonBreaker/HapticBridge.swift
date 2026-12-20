import UIKit
import WebKit

final class HapticBridge: NSObject, WKScriptMessageHandler {
  static let handlerName = "neonHaptics"

  private let light = UIImpactFeedbackGenerator(style: .light)
  private let medium = UIImpactFeedbackGenerator(style: .medium)
  private let heavy = UIImpactFeedbackGenerator(style: .heavy)
  private let selection = UISelectionFeedbackGenerator()
  private let notification = UINotificationFeedbackGenerator()
  private var lastPulseAt: TimeInterval = 0

  override init() {
    super.init()
    prepare()
  }

  func prepare() {
    light.prepare()
    medium.prepare()
    heavy.prepare()
    selection.prepare()
    notification.prepare()
  }

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    let kind = (message.body as? String) ?? "light"
    pulse(kind)
  }

  func pulse(_ kind: String) {
    let now = ProcessInfo.processInfo.systemUptime
    if now - lastPulseAt < 0.03 {
      return
    }
    lastPulseAt = now

    switch kind {
    case "select":
      selection.selectionChanged()
      selection.prepare()
    case "medium":
      medium.impactOccurred()
      medium.prepare()
    case "heavy":
      heavy.impactOccurred(intensity: 1)
      heavy.prepare()
    case "success":
      notification.notificationOccurred(.success)
      notification.prepare()
    case "warning":
      notification.notificationOccurred(.warning)
      notification.prepare()
    case "light":
      light.impactOccurred()
      light.prepare()
    default:
      light.impactOccurred()
      light.prepare()
    }
  }
}
