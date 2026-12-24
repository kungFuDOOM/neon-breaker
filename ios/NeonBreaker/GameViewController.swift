import UIKit
import WebKit

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
  private var webView: WKWebView!
  private let hapticBridge = HapticBridge()
  private let schemeHandler: BundleSchemeHandler
  private let splashView = UIView()
  private let splashIcon = UIImageView()
  private let errorOverlay = UIView()
  private let errorTitleLabel = UILabel()
  private let errorMessageLabel = UILabel()
  private let retryButton = UIButton(type: .system)
  private var didFinishInitialLoad = false
  private var isBackgrounded = false

  private static let neonBackground = UIColor(red: 4 / 255, green: 6 / 255, blue: 14 / 255, alpha: 1)
  private static let neonCyan = UIColor(red: 0, green: 229 / 255, blue: 1, alpha: 1)
  private static let neonCrimson = UIColor(red: 1, green: 46 / 255, blue: 76 / 255, alpha: 1)

  init() {
    let wwwRoot =
      Bundle.main.resourceURL?.appendingPathComponent("www", isDirectory: true)
      ?? Bundle.main.bundleURL.appendingPathComponent("www", isDirectory: true)
    self.schemeHandler = BundleSchemeHandler(wwwRoot: wwwRoot)
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override var prefersStatusBarHidden: Bool { true }
  override var prefersHomeIndicatorAutoHidden: Bool { true }
  override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
  override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation { .fade }

  override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
    if UIDevice.current.userInterfaceIdiom == .pad {
      return .all
    }
    return [.portrait, .landscapeLeft, .landscapeRight]
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = Self.neonBackground
    configureWebView()
    configureSplash()
    configureErrorOverlay()
    bindAudioLifecycle()
    loadGame()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    setNeedsStatusBarAppearanceUpdate()
    setNeedsUpdateOfHomeIndicatorAutoHidden()
    setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
    hapticBridge.prepare()
    AudioSessionController.shared.activate()
  }

  func handleAppBackgrounded() {
    guard !isBackgrounded else { return }
    isBackgrounded = true
    suspendWebAudio()
    AudioSessionController.shared.deactivate()
  }

  func handleAppForegrounded() {
    isBackgrounded = false
    AudioSessionController.shared.activate()
    resumeWebAudio()
    hapticBridge.prepare()
  }

  private func configureWebView() {
    let userContent = WKUserContentController()
    userContent.add(hapticBridge, name: HapticBridge.handlerName)
    userContent.addUserScript(
      WKUserScript(
        source: Self.nativeBootstrapJS,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true
      )
    )

    let config = WKWebViewConfiguration()
    config.userContentController = userContent
    config.setURLSchemeHandler(schemeHandler, forURLScheme: BundleSchemeHandler.scheme)
    config.allowsInlineMediaPlayback = true
    config.mediaTypesRequiringUserActionForPlayback = []
    config.allowsAirPlayForMediaPlayback = false
    config.allowsPictureInPictureMediaPlayback = false
    config.defaultWebpagePreferences.allowsContentJavaScript = true
    if #available(iOS 15.4, *) {
      config.preferences.isElementFullscreenEnabled = true
    }

    let webView = WKWebView(frame: view.bounds, configuration: config)
    webView.translatesAutoresizingMaskIntoConstraints = false
    webView.navigationDelegate = self
    webView.uiDelegate = self
    webView.isOpaque = false
    webView.backgroundColor = Self.neonBackground
    webView.scrollView.backgroundColor = Self.neonBackground
    webView.scrollView.isScrollEnabled = false
    webView.scrollView.bounces = false
    webView.scrollView.alwaysBounceVertical = false
    webView.scrollView.alwaysBounceHorizontal = false
    webView.scrollView.showsVerticalScrollIndicator = false
    webView.scrollView.showsHorizontalScrollIndicator = false
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.scrollView.contentInset = .zero
    webView.scrollView.scrollIndicatorInsets = .zero
    webView.scrollView.minimumZoomScale = 1
    webView.scrollView.maximumZoomScale = 1
    webView.scrollView.pinchGestureRecognizer?.isEnabled = false
    webView.scrollView.keyboardDismissMode = .none
    webView.allowsBackForwardNavigationGestures = false
    webView.allowsLinkPreview = false
    webView.alpha = 0
    if #available(iOS 16.4, *) {
      webView.isInspectable = true
    }

    view.addSubview(webView)
    NSLayoutConstraint.activate([
      webView.topAnchor.constraint(equalTo: view.topAnchor),
      webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
    self.webView = webView
  }

  private func configureSplash() {
    splashView.translatesAutoresizingMaskIntoConstraints = false
    splashView.backgroundColor = Self.neonBackground
    splashIcon.translatesAutoresizingMaskIntoConstraints = false
    splashIcon.image = UIImage(named: "LaunchIcon")
    splashIcon.contentMode = .scaleAspectFit
    splashIcon.layer.cornerRadius = 28
    splashIcon.clipsToBounds = true
    splashView.addSubview(splashIcon)
    view.addSubview(splashView)
    NSLayoutConstraint.activate([
      splashView.topAnchor.constraint(equalTo: view.topAnchor),
      splashView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      splashView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      splashView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      splashIcon.centerXAnchor.constraint(equalTo: splashView.centerXAnchor),
      splashIcon.centerYAnchor.constraint(equalTo: splashView.centerYAnchor),
      splashIcon.widthAnchor.constraint(equalToConstant: 180),
      splashIcon.heightAnchor.constraint(equalToConstant: 180),
    ])
  }

  private func configureErrorOverlay() {
    errorOverlay.translatesAutoresizingMaskIntoConstraints = false
    errorOverlay.backgroundColor = Self.neonBackground
    errorOverlay.isHidden = true

    errorTitleLabel.translatesAutoresizingMaskIntoConstraints = false
    errorTitleLabel.text = "NEON BREAKER"
    errorTitleLabel.textColor = Self.neonCyan
    errorTitleLabel.font = .systemFont(ofSize: 28, weight: .heavy)
    errorTitleLabel.textAlignment = .center

    errorMessageLabel.translatesAutoresizingMaskIntoConstraints = false
    errorMessageLabel.textColor = UIColor(white: 0.92, alpha: 1)
    errorMessageLabel.font = .systemFont(ofSize: 16, weight: .semibold)
    errorMessageLabel.textAlignment = .center
    errorMessageLabel.numberOfLines = 0

    retryButton.translatesAutoresizingMaskIntoConstraints = false
    retryButton.setTitle("RETRY", for: .normal)
    retryButton.setTitleColor(.white, for: .normal)
    retryButton.titleLabel?.font = .systemFont(ofSize: 17, weight: .heavy)
    retryButton.backgroundColor = Self.neonCrimson
    retryButton.layer.cornerRadius = 12
    retryButton.contentEdgeInsets = UIEdgeInsets(top: 12, left: 28, bottom: 12, right: 28)
    retryButton.addTarget(self, action: #selector(retryLoad), for: .touchUpInside)

    let stack = UIStackView(arrangedSubviews: [errorTitleLabel, errorMessageLabel, retryButton])
    stack.translatesAutoresizingMaskIntoConstraints = false
    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 16

    errorOverlay.addSubview(stack)
    view.addSubview(errorOverlay)
    NSLayoutConstraint.activate([
      errorOverlay.topAnchor.constraint(equalTo: view.topAnchor),
      errorOverlay.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      errorOverlay.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      errorOverlay.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      stack.leadingAnchor.constraint(equalTo: errorOverlay.layoutMarginsGuide.leadingAnchor, constant: 12),
      stack.trailingAnchor.constraint(equalTo: errorOverlay.layoutMarginsGuide.trailingAnchor, constant: -12),
      stack.centerYAnchor.constraint(equalTo: errorOverlay.centerYAnchor),
    ])
  }

  private func bindAudioLifecycle() {
    AudioSessionController.shared.onInterrupted = { [weak self] in
      self?.suspendWebAudio()
    }
    AudioSessionController.shared.onResumed = { [weak self] in
      self?.resumeWebAudio()
    }
  }

  private func loadGame() {
    hideError()
    didFinishInitialLoad = false
    webView.alpha = 0
    splashView.isHidden = false
    splashView.alpha = 1

    let indexURL =
      Bundle.main.resourceURL?
      .appendingPathComponent("www", isDirectory: true)
      .appendingPathComponent("index.html")
    guard let indexURL, FileManager.default.fileExists(atPath: indexURL.path) else {
      showError("NEON BREAKER assets are missing. Rebuild the app so the web bundle is copied into www/.")
      return
    }
    guard let url = URL(string: "\(BundleSchemeHandler.scheme)://\(BundleSchemeHandler.host)/index.html")
    else {
      showError("Could not construct the local game URL.")
      return
    }
    webView.load(URLRequest(url: url))
  }

  @objc private func retryLoad() {
    loadGame()
  }

  private func showError(_ message: String) {
    splashView.isHidden = true
    webView.alpha = 0
    errorMessageLabel.text = message
    errorOverlay.isHidden = false
    view.bringSubviewToFront(errorOverlay)
  }

  private func hideError() {
    errorOverlay.isHidden = true
  }

  private func revealGame() {
    hideError()
    webView.alpha = 1
    UIView.animate(withDuration: 0.28, delay: 0.05, options: [.curveEaseOut]) {
      self.splashView.alpha = 0
    } completion: { _ in
      self.splashView.isHidden = true
    }
  }

  private func suspendWebAudio() {
    webView?.evaluateJavaScript(Self.suspendAudioJS, completionHandler: nil)
  }

  private func resumeWebAudio() {
    guard didFinishInitialLoad, !isBackgrounded else { return }
    webView?.evaluateJavaScript(Self.resumeAudioJS, completionHandler: nil)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    didFinishInitialLoad = true
    revealGame()
    if isBackgrounded {
      suspendWebAudio()
    }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    showError("Failed to load NEON BREAKER: \(error.localizedDescription)")
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    showError("Failed to load NEON BREAKER: \(error.localizedDescription)")
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    showError("NEON BREAKER stopped unexpectedly. Tap Retry to reload the fight.")
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.cancel)
      return
    }
    if url.scheme == BundleSchemeHandler.scheme || url.scheme == "about" {
      decisionHandler(.allow)
      return
    }
    decisionHandler(.cancel)
  }

  private static let nativeBootstrapJS = """
    (function () {
      try {
        document.documentElement.classList.add('ios-native');
      } catch (e) {}
      document.addEventListener('pointerdown', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var button = target.closest('button');
        if (!button || button.classList.contains('touch-btn')) return;
        try {
          window.webkit.messageHandlers.neonHaptics.postMessage('select');
        } catch (err) {}
      }, true);
    })();
    """

  private static let suspendAudioJS = """
    (function () {
      try {
        window.dispatchEvent(new Event('neonbreaker-suspend-audio'));
      } catch (e) {}
    })();
    """

  private static let resumeAudioJS = """
    (function () {
      try {
        window.dispatchEvent(new Event('neonbreaker-resume-audio'));
      } catch (e) {}
    })();
    """
}
