import AVFoundation
import UIKit

/// Keeps game audio aligned with iOS expectations: ambient playback that respects
/// the mute switch, and a clean pause/resume across background transitions.
final class AudioSessionController {
  static let shared = AudioSessionController()

  private var interruptionObserver: NSObjectProtocol?
  var onInterrupted: (() -> Void)?
  var onResumed: (() -> Void)?

  private init() {}

  func activate() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
      try session.setActive(true, options: [])
    } catch {
      // Audio session setup is best-effort; the WebView can still play after a tap.
    }
    startObservingInterruptions()
  }

  func deactivate() {
    let session = AVAudioSession.sharedInstance()
    try? session.setActive(false, options: [.notifyOthersOnDeactivation])
  }

  private func startObservingInterruptions() {
    guard interruptionObserver == nil else { return }
    interruptionObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] notification in
      self?.handleInterruption(notification)
    }
  }

  private func handleInterruption(_ notification: Notification) {
    guard
      let info = notification.userInfo,
      let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: typeValue)
    else {
      return
    }

    switch type {
    case .began:
      onInterrupted?()
    case .ended:
      let optionsValue = info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      let options = AVAudioSession.InterruptionOptions(rawValue: optionsValue)
      if options.contains(.shouldResume) {
        activate()
        onResumed?()
      }
    @unknown default:
      break
    }
  }
}
