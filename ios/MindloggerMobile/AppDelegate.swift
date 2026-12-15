import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import TSBackgroundFetch
import Firebase
import react_native_orientation_director

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  // Set by SceneDelegate once the scene connects. Kept here because
  // react-native-unity and the orientation check below look the main window
  // up through the app delegate.
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  // Saved so SceneDelegate can hand them to React Native together with any
  // link the app was opened from.
  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory
    self.launchOptions = launchOptions

    // The window and React Native start in SceneDelegate: apps built with
    // the iOS 27 SDK must use the scene lifecycle or they won't launch.

    FirebaseApp.configure()
    TSBackgroundFetch.sharedInstance().didFinishLaunching();

    return true
  }

  func application(
    _ application: UIApplication,
    supportedInterfaceOrientationsFor window: UIWindow?
  ) -> UIInterfaceOrientationMask {
    // The main window (constrained by OrientationAwareRootViewController) and
    // Unity's window keep a static mask so Unity can't crash on relaunch into a
    // landscape activity (M2-10056)
    if window === self.window || isUnityWindow(window) {
      return [.portrait, .landscapeLeft, .landscapeRight]
    }
    // Other windows (alerts, system prompts) follow orientation-director.
    // Before JS locks, the director holds Info.plist's full set, so treat any
    // mask containing portrait as portrait-only.
    let mask = OrientationDirector.getSupportedInterfaceOrientationsForWindow()
    return mask.contains(.portrait) ? .portrait : mask
  }

  private func isUnityWindow(_ window: UIWindow?) -> Bool {
    guard let root = window?.rootViewController else { return false }
    return NSStringFromClass(type(of: root)).hasPrefix("Unity")
  }
}

// Owns the app's window under the scene lifecycle. Deep links and universal
// links arrive here instead of on the app delegate.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard
      let windowScene = scene as? UIWindowScene,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate
    else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    appDelegate.reactNativeFactory?.startReactNative(
      withModuleName: "MindloggerMobile",
      in: window,
      launchOptions: launchOptions(appDelegate.launchOptions, connectionOptions)
    )
  }

  // React Native reads the link the app was opened from (Linking.getInitialURL)
  // out of the launch options, but under scenes that link comes in the
  // connection options. Copy it across in the shape React Native expects.
  private func launchOptions(
    _ appLaunchOptions: [UIApplication.LaunchOptionsKey: Any]?,
    _ connectionOptions: UIScene.ConnectionOptions
  ) -> [UIApplication.LaunchOptionsKey: Any] {
    var options = appLaunchOptions ?? [:]

    if let url = connectionOptions.urlContexts.first?.url {
      options[.url] = url
    } else if let activity = connectionOptions.userActivities.first(where: {
      $0.activityType == NSUserActivityTypeBrowsingWeb
    }) {
      options[.userActivityDictionary] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": activity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": activity,
      ]
    }

    return options
  }

  // A link opened while the app is already running.
  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
    }
  }

  // A universal link opened while the app is already running.
  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.application(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in }
    )
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }

  override func createRootViewController() -> UIViewController {
    return OrientationAwareRootViewController()
  }
}

class OrientationAwareRootViewController: UIViewController {
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
    // Constrain view controller to orientations configured by react-native-orientation-director
    // Intersects with the app's static orientation mask above (M2-10056)
    return OrientationDirector.getSupportedInterfaceOrientationsForWindow()
  }
}
