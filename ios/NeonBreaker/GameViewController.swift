import UIKit
import WebKit

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
  private var webView: WKWebView!
  private let hapticBridge = HapticBridge()
  private let schemeHandler: BundleSchemeHandler
  private let statusLabel = UILabel()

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
    view.backgroundColor = UIColor(red: 4 / 255, green: 6 / 255, blue: 14 / 255, alpha: 1)
    configureWebView()
    configureStatusLabel()
    loadGame()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    setNeedsStatusBarAppearanceUpdate()
    setNeedsUpdateOfHomeIndicatorAutoHidden()
    setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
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
    webView.backgroundColor = view.backgroundColor
    webView.scrollView.backgroundColor = view.backgroundColor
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

  private func configureStatusLabel() {
    statusLabel.translatesAutoresizingMaskIntoConstraints = false
    statusLabel.textColor = UIColor(white: 0.92, alpha: 1)
    statusLabel.font = .systemFont(ofSize: 15, weight: .semibold)
    statusLabel.textAlignment = .center
    statusLabel.numberOfLines = 0
    statusLabel.isHidden = true
    view.addSubview(statusLabel)
    NSLayoutConstraint.activate([
      statusLabel.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
      statusLabel.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
      statusLabel.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
  }

  private func loadGame() {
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

  private func showError(_ message: String) {
    statusLabel.text = message
    statusLabel.isHidden = false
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
}
