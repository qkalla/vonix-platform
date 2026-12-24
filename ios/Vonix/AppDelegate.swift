internal import Expo
import FirebaseCore
import React
import ReactAppDependencyProvider

@main
class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {
  var window: UIWindow?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

#if os(iOS) || os(tvOS)
// @generated begin @react-native-firebase/app-didFinishLaunchingWithOptions - expo prebuild (DO NOT MODIFY) sync-10e8520570672fd76b2403b7e1e27f5198a6349a
FirebaseApp.configure()
// @generated end @react-native-firebase/app-didFinishLaunchingWithOptions
#endif

    // --- Native fatal handler: capture the real JS error + stack before abort() ---
    installNativeFatalHandler()

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  // MARK: - Native fatal diagnostics

  /// Installs RCTSetFatalHandler / RCTSetFatalExceptionHandler so the actual
  /// JS error message, name, reason, and JS stack are written to
  /// Documents/vonix-fatal-native.txt before RCTFatal → abort() runs.
  /// Chains to any previously installed handler so existing behavior is preserved.
  private func installNativeFatalHandler() {
    guard let documents = FileManager.default.urls(
      for: .documentDirectory, in: .userDomainMask
    ).first else { return }
    let fatalLogURL = documents.appendingPathComponent("vonix-fatal-native.txt")

    let previousFatalHandler = RCTGetFatalHandler()
    RCTSetFatalHandler { error in
      guard let error = error else { return }
      let nsError = error as NSError
      Self.appendFatalLog(
        to: fatalLogURL,
        label: "RCTFatalHandler",
        domain: nsError.domain,
        code: Int(nsError.code),
        description: nsError.localizedDescription,
        jsStack: nsError.userInfo[RCTJSStackTraceKey] as? [Any],
        extraData: nsError.userInfo[RCTJSExtraDataKey] as? String,
        callStack: Thread.callStackSymbols
      )
      previousFatalHandler?(error)
    }

    let previousFatalExceptionHandler = RCTGetFatalExceptionHandler()
    RCTSetFatalExceptionHandler { exception in
      guard let exception = exception else { return }
      Self.appendFatalLog(
        to: fatalLogURL,
        label: "RCTFatalExceptionHandler",
        domain: "",
        code: 0,
        description: "\(exception.name): \(exception.reason ?? "")",
        jsStack: nil,
        extraData: nil,
        callStack: exception.callStackSymbols
      )
      previousFatalExceptionHandler?(exception)
    }
  }

  private static func appendFatalLog(
    to url: URL,
    label: String,
    domain: String,
    code: Int,
    description: String,
    jsStack: [Any]?,
    extraData: String?,
    callStack: [String]
  ) {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let timestamp = formatter.string(from: Date())

    var log = "\(timestamp) [\(label)] domain: \(domain) code: \(code) message: \(description)\n"
    if let jsStack = jsStack, !jsStack.isEmpty {
      log += "  JS Stack: \(jsStack)\n"
    }
    if let extraData = extraData {
      log += "  Extra Data: \(extraData)\n"
    }
    log += "  ObjC Stack:\n    \(callStack.joined(separator: "\n    "))\n"
    log += "---\n"

    do {
      var existing = ""
      if FileManager.default.fileExists(atPath: url.path),
        let data = try? String(contentsOf: url, encoding: .utf8)
      {
        existing = data
      }
      try (existing + log).write(to: url, atomically: true, encoding: .utf8)
    } catch {
      // Never let the diagnostic handler crash the app.
    }
  }

  // Linking API
  public override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
// @generated begin @react-native-firebase/auth-openURL - expo prebuild (DO NOT MODIFY)
    if url.host?.lowercased() == "firebaseauth" {
      // invocations for Firebase Auth are handled elsewhere and should not be forwarded to Expo Router
      return false
    }
// @generated end @react-native-firebase/auth-openURL
    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)
  }

  // Universal Links
  public override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    let result = RCTLinkingManager.application(application, continue: userActivity, restorationHandler: restorationHandler)
    return super.application(application, continue: userActivity, restorationHandler: restorationHandler) || result
  }
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  // Extension point for config-plugins

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    // needed to return the correct URL for expo-dev-client.
    bridge.bundleURL ?? bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}

@objc(VonixSceneDelegate)
class VonixSceneDelegate: ExpoAppSceneDelegate {}
