import ActivityKit
import ExpoModulesCore
import Foundation

@available(iOS 16.2, *)
private extension VonixLiveActivityStatePayload {
  var contentState: VonixOrderActivityAttributes.ContentState {
    VonixOrderActivityAttributes.ContentState(
      orderStatus: orderStatus,
      serviceKind: serviceKind,
      driverName: driverName,
      vehicleModel: vehicleModel,
      licensePlate: licensePlate,
      etaMinutes: etaMinutes,
      etaAt: VonixLiveActivitiesModule.parseDate(etaAt),
      progressRatio: min(1, max(0, progressRatio)),
      finalPrice: finalPrice,
      distanceLeftMeters: distanceLeftMeters,
      stageStartedAt: VonixLiveActivitiesModule.parseDate(stageStartedAt)
    )
  }
}

public final class VonixLiveActivitiesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VonixLiveActivities")

    AsyncFunction("isAvailable") { () -> Bool in
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    AsyncFunction("start") {
      (
        orderId: String,
        serviceLabel: String,
        stateJson: String
      ) async throws -> Bool in
      guard #available(iOS 16.2, *) else {
        return false
      }
      guard ActivityAuthorizationInfo().areActivitiesEnabled else {
        throw LiveActivityError.activitiesDisabled
      }
      let state = try Self.decodeState(stateJson)
      let content = ActivityContent(state: state, staleDate: nil)
      if let activity = Activity<VonixOrderActivityAttributes>.activities.first(
        where: { $0.attributes.orderId == orderId }
      ) {
        await activity.update(content)
        return true
      }
      _ = try await Activity.request(
        attributes: VonixOrderActivityAttributes(
          orderId: orderId,
          serviceLabel: serviceLabel
        ),
        content: content,
        pushType: nil
      )
      return true
    }

    AsyncFunction("update") {
      (orderId: String, stateJson: String) async throws -> Bool in
      guard #available(iOS 16.2, *) else {
        return false
      }
      guard let activity = Activity<VonixOrderActivityAttributes>.activities.first(
        where: { $0.attributes.orderId == orderId }
      ) else {
        return false
      }
      await activity.update(
        ActivityContent(
          state: try Self.decodeState(stateJson),
          staleDate: nil
        )
      )
      return true
    }

    AsyncFunction("end") {
      (orderId: String, finalStatus: String, stateJson: String?) async throws -> Void in
      guard #available(iOS 16.2, *) else {
        return
      }
      let matching = Activity<VonixOrderActivityAttributes>.activities.filter {
        $0.attributes.orderId == orderId
      }
      let finalState: VonixOrderActivityAttributes.ContentState? =
        stateJson.flatMap { try? Self.decodeState($0) }
      let normalizedFinal = finalStatus.uppercased()
      let completed = normalizedFinal == "COMPLETED" || normalizedFinal == "DELIVERED"
      let cancelled = normalizedFinal == "CANCELLED" || normalizedFinal == "FAILED"
      for activity in matching {
        let state = finalState ?? {
          var fallback = activity.content.state
          if completed {
            fallback.orderStatus = .completed
            fallback.progressRatio = 1
            fallback.etaMinutes = nil
            fallback.etaAt = nil
            fallback.distanceLeftMeters = 0
          } else if cancelled {
            fallback.orderStatus = .cancelled
            fallback.etaMinutes = nil
            fallback.etaAt = nil
          }
          return fallback
        }()
        await activity.end(
          ActivityContent(state: state, staleDate: nil),
          dismissalPolicy: (completed || cancelled)
            ? .immediate
            : .default
        )
      }
    }

    AsyncFunction("endAll") { () async throws -> Void in
      guard #available(iOS 16.2, *) else {
        return
      }
      for activity in Activity<VonixOrderActivityAttributes>.activities {
        var state = activity.content.state
        state.orderStatus = .cancelled
        state.etaMinutes = nil
        await activity.end(
          ActivityContent(state: state, staleDate: nil),
          dismissalPolicy: .immediate
        )
      }
    }
  }

  @available(iOS 16.2, *)
  static func decodeState(_ value: String) throws -> VonixOrderActivityAttributes.ContentState {
    guard let data = value.data(using: .utf8) else {
      throw LiveActivityError.invalidState
    }
    return try JSONDecoder().decode(VonixLiveActivityStatePayload.self, from: data).contentState
  }

  static func parseDate(_ value: String?) -> Date? {
    guard let value, !value.isEmpty else {
      return nil
    }
    let formatter = ISO8601DateFormatter()
    if let date = formatter.date(from: value) {
      return date
    }
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.date(from: value)
  }
}

private enum LiveActivityError: Error, LocalizedError {
  case activitiesDisabled
  case invalidState

  var errorDescription: String? {
    switch self {
    case .activitiesDisabled:
      return "Live Activities are disabled in iOS Settings for Vonix."
    case .invalidState:
      return "The Live Activity update payload was invalid."
    }
  }
}
