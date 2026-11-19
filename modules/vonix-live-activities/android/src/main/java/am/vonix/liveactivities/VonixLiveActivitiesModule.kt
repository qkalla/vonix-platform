package am.vonix.liveactivities

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import kotlin.math.roundToInt

class VonixLiveActivitiesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VonixLiveActivities")

    AsyncFunction("isAvailable") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val permissionGranted =
        Build.VERSION.SDK_INT < 33 ||
          context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
      permissionGranted &&
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
          .areNotificationsEnabled()
    }

    AsyncFunction("start") {
        orderId: String,
        serviceLabel: String,
        stateJson: String ->
      val context = requireNotificationsPermission()
      createNotificationChannel(context)
      notify(context, orderId, serviceLabel, parseState(stateJson))
      true
    }

    AsyncFunction("update") {
        orderId: String,
        stateJson: String ->
      val context = requireNotificationsPermission()
      val notification = activeNotification(context, orderId) ?: return@AsyncFunction false
      val serviceLabel = notification.extras.getString("android.title") ?: "Vonix"
      notify(context, orderId, serviceLabel, parseState(stateJson))
      true
    }

    AsyncFunction("end") { orderId: String, _: String, _: String? ->
      val context = appContext.reactContext ?: return@AsyncFunction
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .cancel(notificationId(orderId))
    }
  }

  private fun requireNotificationsPermission(): Context {
    val context = appContext.reactContext
      ?: throw IllegalStateException("Vonix is not ready to display live order notifications.")
    if (
      Build.VERSION.SDK_INT >= 33 &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      throw IllegalStateException("Allow notifications for Vonix to show live order progress.")
    }
    if (!(context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .areNotificationsEnabled()
    ) {
      throw IllegalStateException("Notifications are disabled for Vonix.")
    }
    return context
  }

  private fun createNotificationChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(
      NotificationChannel(
        CHANNEL_ID,
        "Live order progress",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Ongoing status and delivery progress for active Vonix orders."
        setShowBadge(false)
      }
    )
  }

  private fun activeNotification(context: Context, orderId: String): Notification? {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    return manager.activeNotifications
      .firstOrNull { it.id == notificationId(orderId) }
      ?.notification
  }

  private fun notify(
    context: Context,
    orderId: String,
    serviceLabel: String,
    state: LiveActivityState
  ) {
    val percent = (state.progressRatio.coerceIn(0.0, 1.0) * 100).roundToInt()
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, CHANNEL_ID)
    } else {
      Notification.Builder(context).setPriority(Notification.PRIORITY_LOW)
    }
    builder
      .setSmallIcon(vehicleIcon(serviceLabel))
      .setContentTitle(serviceLabel)
      .setContentText(state.summary())
      .setSubText("Vonix · ${state.statusLabel()}")
      .setCategory(Notification.CATEGORY_PROGRESS)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setProgress(100, percent, state.orderStatus == "SEARCHING")
      .setVisibility(Notification.VISIBILITY_PUBLIC)

    (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
      .notify(notificationId(orderId), builder.build())
  }

  private fun vehicleIcon(serviceLabel: String): Int {
    val label = serviceLabel.lowercase()
    return when {
      label.contains("cargo") || label.contains("truck") -> R.drawable.vonix_cargo
      label.contains("moped") || label.contains("courier") ||
        label.contains("food") || label.contains("grocery") -> R.drawable.vonix_moped
      else -> R.drawable.vonix_car
    }
  }

  private fun parseState(value: String): LiveActivityState {
    val json = JSONObject(value)
    return LiveActivityState(
      orderStatus = json.optString("orderStatus", "SEARCHING"),
      driverName = json.optString("driverName").ifBlank { null },
      vehicleModel = json.optString("vehicleModel").ifBlank { null },
      licensePlate = json.optString("licensePlate").ifBlank { null },
      etaMinutes = if (json.has("etaMinutes")) json.optInt("etaMinutes") else null,
      progressRatio = json.optDouble("progressRatio", 0.0),
      finalPrice = json.optString("finalPrice").ifBlank { null },
      distanceLeftMeters = if (json.has("distanceLeftMeters")) json.optInt("distanceLeftMeters") else null,
    )
  }

  private fun notificationId(orderId: String) = orderId.hashCode() and 0x7fffffff

  private data class LiveActivityState(
    val orderStatus: String,
    val driverName: String?,
    val vehicleModel: String?,
    val licensePlate: String?,
    val etaMinutes: Int?,
    val progressRatio: Double,
    val finalPrice: String?,
    val distanceLeftMeters: Int?,
  ) {
    fun statusLabel(): String = when (orderStatus) {
      "SEARCHING" -> "Searching"
      "ACCEPTED" -> "Driver assigned"
      "ARRIVED" -> "Driver arrived"
      "IN_TRIP" -> "On trip"
      "COMPLETED" -> "Completed"
      else -> "Updating"
    }

    fun summary(): String = when (orderStatus) {
      "SEARCHING" -> "Finding nearest driver..."
      "ACCEPTED" -> listOfNotNull(
        vehicleModel,
        licensePlate?.let { "Plate $it" },
        etaMinutes?.let { "arriving in $it min" },
      ).joinToString(" · ").ifBlank { "Driver assigned" }
      "ARRIVED" -> "Driver has arrived outside"
      "IN_TRIP" -> listOfNotNull(
        etaMinutes?.let { "ETA $it min" },
        distanceLeftMeters?.let { formatDistance(it) },
        finalPrice,
      ).joinToString(" · ").ifBlank { "On trip" }
      "COMPLETED" -> listOfNotNull("Trip completed", finalPrice).joinToString(" · ")
      else -> "Live order update"
    }

    private fun formatDistance(meters: Int): String =
      if (meters < 950) "${maxOf(10, (meters / 10) * 10)} m" else "%.1f km".format(meters / 1000.0)
  }

  private companion object {
    const val CHANNEL_ID = "vonix_live_order_progress"
  }
}
