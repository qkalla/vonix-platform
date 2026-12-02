import ActivityKit
import Foundation

@available(iOS 16.2, *)
enum VonixLiveActivityOrderStatus: String, Codable, Hashable {
  case searching = "SEARCHING"
  case accepted = "ACCEPTED"
  case arrived = "ARRIVED"
  case inTrip = "IN_TRIP"
  case completed = "COMPLETED"
  case cancelled = "CANCELLED"
}

@available(iOS 16.2, *)
struct VonixOrderActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var orderStatus: VonixLiveActivityOrderStatus
    var serviceKind: String?
    var driverName: String?
    var vehicleModel: String?
    var licensePlate: String?
    var etaMinutes: Int?
    var etaAt: Date?
    var progressRatio: Double
    var finalPrice: String?
    var distanceLeftMeters: Int?
    var stageStartedAt: Date?
  }

  var orderId: String
  var serviceLabel: String
}

@available(iOS 16.2, *)
struct VonixLiveActivityStatePayload: Codable {
  var orderStatus: VonixLiveActivityOrderStatus
  var serviceKind: String?
  var driverName: String?
  var vehicleModel: String?
  var licensePlate: String?
  var etaMinutes: Int?
  var etaAt: String?
  var progressRatio: Double
  var finalPrice: String?
  var distanceLeftMeters: Int?
  var stageStartedAt: String?
}
