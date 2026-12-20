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

  func sceneWillResignActive(_ scene: UIScene) {
    gameViewController?.handleAppBackgrounded()
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    gameViewController?.handleAppBackgrounded()
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    gameViewController?.handleAppForegrounded()
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    gameViewController?.handleAppForegrounded()
  }

  private var gameViewController: GameViewController? {
    window?.rootViewController as? GameViewController
  }
}
