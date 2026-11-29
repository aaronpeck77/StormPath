import Foundation
import Capacitor
import StoreKit

/**
 * Thin SKStoreReviewController bridge. The system decides whether the prompt
 * actually appears (at most ~3/year/user, never in TestFlight); this only
 * presents the request. JS decides WHEN to ask — trip end, never mid-drive.
 */
@objc(StormpathStoreReviewPlugin)
public class StormpathStoreReviewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StormpathStoreReviewPlugin"
    public let jsName = "StormpathStoreReview"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise),
    ]

    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let scene = UIApplication.shared.connectedScenes
                .first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve(["ok": true])
        }
    }
}
