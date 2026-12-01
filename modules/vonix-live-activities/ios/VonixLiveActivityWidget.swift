import ActivityKit
import SwiftUI
import WidgetKit

@available(iOS 16.2, *)
@main
struct VonixLiveActivityWidget: WidgetBundle {
  var body: some Widget {
    VonixOrderProgressWidget()
  }
}

@available(iOS 16.2, *)
struct VonixOrderProgressWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: VonixOrderActivityAttributes.self) { context in
      VonixLiveActivityView(context: context)
        .activityBackgroundTint(VonixLiveActivityStyle.obsidian)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      VonixDynamicIsland(context: context).content
    }
  }
}

@available(iOS 16.2, *)
private enum VonixLiveActivityStyle {
  static let obsidian = Color(red: 0.039, green: 0.039, blue: 0.039)
  static let surface = Color(red: 0.082, green: 0.082, blue: 0.082)
  static let border = Color(red: 0.118, green: 0.118, blue: 0.118)
  static let electricBlue = Color(red: 0.0, green: 0.4, blue: 1.0)
  static let electricBlueLight = Color(red: 0.145, green: 0.616, blue: 0.922)
  static let muted = Color(red: 0.631, green: 0.631, blue: 0.655)
}

@available(iOS 16.2, *)
private struct VonixLiveActivityView: View {
  let context: ActivityViewContext<VonixOrderActivityAttributes>

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      header
      stateContent
    }
    .padding(16)
    .foregroundStyle(.white)
  }

  private var header: some View {
    HStack(spacing: 10) {
      Image(systemName: iconName)
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(VonixLiveActivityStyle.electricBlue)
        .frame(width: 30, height: 30)
        .background(VonixLiveActivityStyle.surface)
        .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
      VStack(alignment: .leading, spacing: 2) {
        Text(context.attributes.serviceLabel)
          .font(.headline.weight(.semibold))
          .lineLimit(1)
        Text(serviceHeadline(context.state))
          .font(.caption.weight(.medium))
          .foregroundStyle(VonixLiveActivityStyle.muted)
          .lineLimit(1)
      }
      Spacer(minLength: 8)
      if let eta = etaText {
        Text(eta)
          .font(.subheadline.weight(.bold).monospacedDigit())
          .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
      }
    }
  }

  @ViewBuilder
  private var stateContent: some View {
    switch context.state.orderStatus {
    case .searching:
      searchingContent
    case .accepted:
      acceptedContent
    case .arrived:
      arrivedContent
    case .inTrip:
      tripContent
    case .completed:
      completedContent
    }
  }

  private var searchingContent: some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(serviceHeadline(context.state))
        .font(.subheadline.weight(.medium))
        .foregroundStyle(.white.opacity(0.92))
      ProgressView()
        .progressViewStyle(.linear)
        .tint(VonixLiveActivityStyle.electricBlue)
        .frame(maxWidth: .infinity)
    }
  }

  private var acceptedContent: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 12) {
        vehicleBadge
        VStack(alignment: .leading, spacing: 3) {
          Text(context.state.vehicleModel ?? context.attributes.serviceLabel)
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
          if let plate = context.state.licensePlate {
            Text(plate)
              .font(.caption.weight(.bold).monospaced())
              .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
              .padding(.horizontal, 8)
              .padding(.vertical, 4)
              .background(VonixLiveActivityStyle.surface)
              .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
              .overlay(
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                  .stroke(VonixLiveActivityStyle.border, lineWidth: 1)
              )
          }
        }
        Spacer(minLength: 8)
        arrivalEstimate
      }
      if let driver = context.state.driverName {
        Text("\(serviceActor(context.state)) · \(driver)")
          .font(.caption.weight(.medium))
          .foregroundStyle(VonixLiveActivityStyle.muted)
          .lineLimit(1)
      }
    }
  }

  private var arrivedContent: some View {
    HStack(spacing: 12) {
      Image(systemName: "location.fill")
        .font(.system(size: 18, weight: .semibold))
        .foregroundStyle(VonixLiveActivityStyle.electricBlue)
        .frame(width: 38, height: 38)
        .background(VonixLiveActivityStyle.surface)
        .clipShape(Circle())
      VStack(alignment: .leading, spacing: 3) {
        Text(serviceHeadline(context.state))
          .font(.subheadline.weight(.semibold))
          .lineLimit(1)
        HStack(spacing: 6) {
          Text("Waiting")
            .font(.caption.weight(.medium))
            .foregroundStyle(VonixLiveActivityStyle.muted)
          if let startedAt = context.state.stageStartedAt {
            Text(startedAt, style: .timer)
              .font(.caption.weight(.bold).monospacedDigit())
              .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
          }
        }
      }
      Spacer(minLength: 8)
      vehicleBadge
    }
  }

  private var tripContent: some View {
    VStack(alignment: .leading, spacing: 10) {
      VonixRouteProgressView(
        progress: context.state.progressRatio,
        showsEndpoints: true,
        markerSymbol: vehicleSymbol(context.attributes.serviceLabel)
      )
      HStack(spacing: 12) {
        metric(title: "ETA", value: etaText ?? "Updating")
        metric(
          title: "Distance left",
          value: distanceText(context.state.distanceLeftMeters)
        )
        Spacer(minLength: 8)
        if let price = context.state.finalPrice {
          Text(price)
            .font(.subheadline.weight(.bold).monospacedDigit())
            .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
        }
      }
    }
  }

  private var completedContent: some View {
    HStack(spacing: 12) {
      Image(systemName: "checkmark.circle.fill")
        .font(.system(size: 24, weight: .semibold))
        .foregroundStyle(VonixLiveActivityStyle.electricBlue)
      VStack(alignment: .leading, spacing: 3) {
        Text(context.state.serviceKind == "ride" || context.state.serviceKind == nil ? "Trip completed" : "Order completed")
          .font(.headline.weight(.semibold))
        if let price = context.state.finalPrice {
          Text(price)
            .font(.title3.weight(.bold).monospacedDigit())
            .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
        }
      }
      Spacer(minLength: 8)
      vehicleBadge
    }
  }

  private var vehicleBadge: some View {
    Image(systemName: vehicleSymbol(context.attributes.serviceLabel))
      .font(.system(size: 18, weight: .semibold))
      .foregroundStyle(VonixLiveActivityStyle.electricBlue)
      .frame(width: 38, height: 38)
      .background(VonixLiveActivityStyle.surface)
      .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
      .overlay(
        RoundedRectangle(cornerRadius: 11, style: .continuous)
          .stroke(VonixLiveActivityStyle.border, lineWidth: 1)
      )
  }

  private var arrivalEstimate: some View {
    Group {
      if let eta = etaText {
        Text("Arriving \(eta)")
          .font(.caption.weight(.semibold))
          .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
      } else {
        Text("Driver assigned")
          .font(.caption.weight(.semibold))
          .foregroundStyle(VonixLiveActivityStyle.muted)
      }
    }
  }

  private func metric(title: String, value: String) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(title)
        .font(.caption2.weight(.medium))
        .foregroundStyle(VonixLiveActivityStyle.muted)
      Text(value)
        .font(.caption.weight(.bold).monospacedDigit())
        .lineLimit(1)
    }
  }

  private var iconName: String {
    switch context.state.orderStatus {
    case .searching: return "magnifyingglass"
    case .accepted: return vehicleSymbol(context.attributes.serviceLabel)
    case .arrived: return "mappin.and.ellipse"
    case .inTrip: return "location.north.fill"
    case .completed: return "checkmark.seal.fill"
    }
  }

  private var etaText: String? {
    guard let minutes = context.state.etaMinutes else { return nil }
    if minutes <= 1 { return "now" }
    return "\(minutes) min"
  }
}

@available(iOS 16.2, *)
private struct VonixDynamicIsland {
  let context: ActivityViewContext<VonixOrderActivityAttributes>

  var content: DynamicIsland {
    DynamicIsland(
      expanded: {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: iconName)
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(VonixLiveActivityStyle.electricBlue)
        }
        DynamicIslandExpandedRegion(.trailing) {
          trailingContent
        }
        DynamicIslandExpandedRegion(.center) {
          Text(serviceHeadline(context.state))
            .font(.caption.weight(.semibold))
            .lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          bottomContent
        }
      },
      compactLeading: {
        Image(systemName: iconName)
          .foregroundStyle(VonixLiveActivityStyle.electricBlue)
      },
      compactTrailing: {
        compactTrailing
      },
      minimal: {
        Image(systemName: iconName)
          .foregroundStyle(VonixLiveActivityStyle.electricBlue)
      }
    ).keylineTint(VonixLiveActivityStyle.electricBlue)
  }

  @ViewBuilder
  private var trailingContent: some View {
    switch context.state.orderStatus {
    case .searching:
      ProgressView()
        .progressViewStyle(.circular)
        .tint(VonixLiveActivityStyle.electricBlue)
        .scaleEffect(0.7)
    case .completed:
      if let price = context.state.finalPrice {
        Text(price)
          .font(.caption.weight(.bold).monospacedDigit())
          .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
      }
    default:
      if let eta = etaText {
        Text(eta)
          .font(.caption.weight(.bold).monospacedDigit())
          .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
      }
    }
  }

  @ViewBuilder
  private var compactTrailing: some View {
    switch context.state.orderStatus {
    case .searching:
      ProgressView()
        .progressViewStyle(.circular)
        .tint(VonixLiveActivityStyle.electricBlue)
        .scaleEffect(0.55)
    case .completed:
      Image(systemName: "checkmark")
        .font(.caption2.weight(.bold))
        .foregroundStyle(VonixLiveActivityStyle.electricBlue)
    default:
      if let eta = etaText {
        Text(eta)
          .font(.caption2.weight(.bold).monospacedDigit())
          .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
      }
    }
  }

  @ViewBuilder
  private var bottomContent: some View {
    switch context.state.orderStatus {
    case .searching:
      Text(serviceHeadline(context.state))
        .font(.caption2.weight(.medium))
        .foregroundStyle(VonixLiveActivityStyle.muted)
        .lineLimit(1)
    case .accepted:
      HStack(spacing: 8) {
        if let model = context.state.vehicleModel {
          Text(model)
            .font(.caption2.weight(.semibold))
            .lineLimit(1)
        }
        if let plate = context.state.licensePlate {
          Text(plate)
            .font(.caption2.weight(.bold).monospaced())
            .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
        }
      }
    case .arrived:
      HStack(spacing: 6) {
        Text(serviceHeadline(context.state))
          .font(.caption2.weight(.semibold))
          .lineLimit(1)
        if let startedAt = context.state.stageStartedAt {
          Text(startedAt, style: .timer)
            .font(.caption2.weight(.bold).monospacedDigit())
            .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
        }
      }
    case .inTrip:
      VonixRouteProgressView(
        progress: context.state.progressRatio,
        showsEndpoints: false,
        markerSymbol: vehicleSymbol(context.attributes.serviceLabel)
      )
        .frame(height: 18)
    case .completed:
      if let price = context.state.finalPrice {
        Text("Completed · \(price)")
          .font(.caption.weight(.semibold).monospacedDigit())
          .foregroundStyle(VonixLiveActivityStyle.electricBlueLight)
          .lineLimit(1)
      }
    }
  }

  private var iconName: String {
    switch context.state.orderStatus {
    case .searching: return "magnifyingglass"
    case .accepted: return vehicleSymbol(context.attributes.serviceLabel)
    case .arrived: return "mappin.and.ellipse"
    case .inTrip: return "location.north.fill"
    case .completed: return "checkmark.seal.fill"
    }
  }

  private var etaText: String? {
    guard let minutes = context.state.etaMinutes else { return nil }
    if minutes <= 1 { return "now" }
    return "\(minutes)m"
  }
}

@available(iOS 16.2, *)
private struct VonixRouteProgressView: View {
  let progress: Double
  let showsEndpoints: Bool
  var markerSymbol: String? = nil

  var body: some View {
    GeometryReader { geometry in
      let clamped = progress.clamped(to: 0...1)
      let usableWidth = max(0, geometry.size.width - 20)
      ZStack(alignment: .leading) {
        Capsule()
          .fill(Color.white.opacity(0.14))
          .frame(height: 5)
        Capsule()
          .fill(VonixLiveActivityStyle.electricBlue)
          .frame(width: usableWidth * clamped, height: 5)
          .padding(.leading, 10)
        if showsEndpoints {
          Circle()
            .fill(VonixLiveActivityStyle.muted)
            .frame(width: 8, height: 8)
            .offset(x: 6)
          Circle()
            .fill(VonixLiveActivityStyle.electricBlue)
            .frame(width: 10, height: 10)
            .overlay(Circle().stroke(VonixLiveActivityStyle.obsidian, lineWidth: 2))
            .offset(x: 10 + usableWidth * clamped - 5)
        }
        if let markerSymbol {
          Image(systemName: markerSymbol)
            .font(.system(size: 9, weight: .bold))
            .foregroundStyle(.white)
            .frame(width: 16, height: 16)
            .background(VonixLiveActivityStyle.electricBlue)
            .clipShape(Circle())
            .overlay(Circle().stroke(VonixLiveActivityStyle.obsidian, lineWidth: 1.5))
            .offset(x: 10 + usableWidth * clamped - 8)
        }
      }
      .frame(maxHeight: .infinity)
    }
  }
}

private func serviceActor(_ state: VonixOrderActivityAttributes.ContentState) -> String {
  switch state.serviceKind {
  case "food", "cargo", "moped": return "Courier"
  default: return "Driver"
  }
}

private func serviceHeadline(_ state: VonixOrderActivityAttributes.ContentState) -> String {
  switch state.orderStatus {
  case .searching:
    switch state.serviceKind {
    case "food": return "Confirming your restaurant order..."
    case "cargo": return "Finding a cargo courier..."
    case "moped": return "Finding a moped courier..."
    default: return "Finding nearest driver..."
    }
  case .accepted: return "\(serviceActor(state)) assigned"
  case .arrived: return "\(serviceActor(state)) has arrived outside"
  case .inTrip:
    switch state.serviceKind {
    case "food": return "Courier is on the way"
    case "cargo": return "Cargo courier en route"
    case "moped": return "Moped courier en route"
    default: return "On trip"
    }
  case .completed: return "Completed"
  }
}

private func distanceText(_ meters: Int?) -> String {
  guard let meters else { return "Updating" }
  if meters < 950 { return "\(max(10, ((meters + 5) / 10) * 10)) m" }
  return String(format: "%.1f km", Double(meters) / 1_000)
}

private func vehicleSymbol(_ serviceLabel: String) -> String {
  let value = serviceLabel.lowercased()
  if value.contains("cargo") || value.contains("truck") {
    return "truck.box.fill"
  }
  if value.contains("moped") || value.contains("courier") || value.contains("food") ||
    value.contains("grocery") || value.contains("pharmacy") || value.contains("retail") {
    return "bicycle"
  }
  if value.contains("comfort") || value.contains("business") {
    return "car.side.fill"
  }
  return "car.top.door.front.left.and.front.right"
}

private extension Comparable {
  func clamped(to limits: ClosedRange<Self>) -> Self {
    min(max(self, limits.lowerBound), limits.upperBound)
  }
}
