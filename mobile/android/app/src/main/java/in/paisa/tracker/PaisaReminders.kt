package `in`.paisa.tracker

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Bill reminders and daily / weekly summaries, posted even when the app is closed. The app sends the full list
 * each time something changes; it is stored so it can be set again after a reboot. Alarms are inexact (no
 * exact-alarm permission), so Android may deliver one some minutes late.
 */
class PaisaReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
        PaisaReminders.arm(context)
        return
      }
      val title = intent.getStringExtra("title") ?: return
      var body = intent.getStringExtra("body") ?: ""
      if (intent.getBooleanExtra("daily", false)) body = PaisaReminders.todayLine(context)
      val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
      val silent = intent.getBooleanExtra("quiet", false) && (hour >= 22 || hour < 7)
      LiveNotification.postAlert(context, title, body, intent.getIntExtra("id", 30000), !silent, "info")
    } catch (_: Exception) { /* a reminder must never crash the app */ }
  }
}

object PaisaReminders {
  private const val KEY = "reminders"
  private const val FIRST_ID = 30000
  private const val MAX = 40

  fun save(context: Context, json: String) {
    context.getSharedPreferences(PaisaWidgetProvider.PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
    arm(context)
  }

  /** Cancels every pending reminder, then sets the stored ones that are still in the future. */
  fun arm(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    for (id in FIRST_ID until FIRST_ID + MAX) {
      alarms.cancel(PendingIntent.getBroadcast(context, id, Intent(context, PaisaReminderReceiver::class.java), flags))
    }
    val json = context.getSharedPreferences(PaisaWidgetProvider.PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return
    val root = JSONObject(json)
    val items = root.getJSONArray("items")
    for (i in 0 until items.length()) {
      val o = items.getJSONObject(i)
      val at = o.getLong("at")
      if (at <= System.currentTimeMillis()) continue
      val id = o.getInt("id")
      val intent = Intent(context, PaisaReminderReceiver::class.java)
        .putExtra("id", id).putExtra("title", o.getString("title")).putExtra("body", o.getString("body"))
        .putExtra("daily", o.optBoolean("daily")).putExtra("quiet", root.optBoolean("quiet"))
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, PendingIntent.getBroadcast(context, id, intent, flags))
    }
  }

  /** Today's spend from the totals the widgets keep, which the SMS receiver updates while the app is closed. */
  fun todayLine(context: Context): String {
    val sp = context.getSharedPreferences(PaisaWidgetProvider.PREFS, Context.MODE_PRIVATE)
    val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = TimeZone.getTimeZone("Asia/Kolkata") }.format(Date())
    val paise = if (sp.getString("dayKey", null) == today) sp.getLong("todayDebit", 0) else 0L
    return if (paise == 0L) "No spending recorded today." else "You spent ${NumberFormat.getCurrencyInstance(Locale("en", "IN")).format(paise / 100.0)} today."
  }
}
