import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    window.backgroundColor = UIColor(red: 4 / 255, green: 6 / 255, blue: 14 / 255, alpha: 1)
    window.rootViewController = GameViewController()
    window.makeKeyAndVisible()
    self.window = window
  }
}
