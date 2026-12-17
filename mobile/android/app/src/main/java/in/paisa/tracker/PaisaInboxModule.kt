package `in`.paisa.tracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.app.NotificationCompat
import java.io.File
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray

/** Bridge for on-device inputs: bank SMS (READ_SMS) and payment-app notifications (Notification Access). */
class PaisaInboxModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "PaisaInbox"
  private val PERSONAL_NUMBER = Regex("^\\+?[\\d\\s-]{8,}$")

  /** SMS received after [sinceMs], oldest first. Requires the READ_SMS runtime permission. */
  @ReactMethod
  fun readSms(sinceMs: Double, limit: Int, promise: Promise) {
    try {
      val out = Arguments.createArray()
      ctx.contentResolver.query(
        Uri.parse("content://sms/inbox"),
        arrayOf("_id", "address", "body", "date"),
        "date > ?", arrayOf(sinceMs.toLong().toString()),
        "date ASC LIMIT $limit",
      )?.use { c ->
        while (c.moveToNext()) {
          val addr = c.getString(1) ?: ""
          // Chats with people (plain phone numbers) are never bank alerts: skip them here so a huge inbox stays light on memory.
          // Email-to-SMS senders ("x@y.com") are not registered bank headers: a common way to fake an alert.
          if (PERSONAL_NUMBER.matches(addr) || '@' in addr) continue
          val m = Arguments.createMap()
          m.putString("id", c.getString(0))
          m.putString("address", addr)
          m.putString("body", c.getString(2) ?: "")
          m.putDouble("date", c.getLong(3).toDouble())
          out.pushMap(m)
        }
      }
      promise.resolve(out)
    } catch (e: SecurityException) {
      promise.reject("E_SMS_PERMISSION", "READ_SMS permission not granted", e)
    } catch (e: Exception) {
      promise.reject("E_SMS", e.message, e)
    }
  }

  /** Pushes the headline numbers to the home-screen widget. Amounts are in paise; budgetPct is -1 when no budget is set. */
  @ReactMethod
  fun updateWidget(todayDebit: Double, todayCredit: Double, monthDebit: Double, weekDebit: Double, budgetPct: Int, budgetLabel: String, dayKey: String) {
    PaisaWidgetProvider.save(ctx, todayDebit.toLong(), todayCredit.toLong(), monthDebit.toLong(), weekDebit.toLong(), budgetPct, budgetLabel, dayKey)
  }

  /** Festival on/off for the home-screen widgets. greeting = "" turns it off; particles is a comma-separated emoji list. */
  @ReactMethod
  fun setWidgetFestival(greeting: String, particles: String, accent: String) {
    PaisaWidgetProvider.saveFestival(ctx, greeting, particles, accent)
  }

  /** Lock-screen / notification-shade card with today's spend (kept in step by the app, the SMS receiver and the notification listener). */
  @ReactMethod
  fun setLockScreenCard(enabled: Boolean) { LiveNotification.setEnabled(ctx, enabled) }

  @ReactMethod
  fun isLockScreenCardEnabled(promise: Promise) { promise.resolve(LiveNotification.enabled(ctx)) }

  /** FLAG_SECURE: blocks screenshots / screen recording and blanks the recent-apps thumbnail. */
  @ReactMethod
  fun setSecureScreen(enabled: Boolean) {
    ctx.getSharedPreferences(PaisaWidgetProvider.PREFS, Context.MODE_PRIVATE).edit().putBoolean("secureScreen", enabled).apply()
    val a = ctx.currentActivity ?: return
    a.runOnUiThread {
      if (enabled) a.window.setFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE, android.view.WindowManager.LayoutParams.FLAG_SECURE)
      else a.window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
    }
  }

  @ReactMethod
  fun isSecureScreen(promise: Promise) { promise.resolve(ctx.getSharedPreferences(PaisaWidgetProvider.PREFS, Context.MODE_PRIVATE).getBoolean("secureScreen", true)) }

  /** A coloured notification when a payment is detected (bank SMS / UPI app). */
  @ReactMethod
  fun setPaymentNotifications(enabled: Boolean) { LiveNotification.setTxnEnabled(ctx, enabled) }

  @ReactMethod
  fun isPaymentNotificationsEnabled(promise: Promise) { promise.resolve(LiveNotification.txnEnabled(ctx)) }

  /** Posts a colourful budget alert. level: "over" (red), "warn" (amber) or anything else (info). Sound is per channel on Android. */
  @ReactMethod
  fun notify(title: String, body: String, id: Int, sound: Boolean, level: String) {
    LiveNotification.postAlert(ctx, title, body, id, sound, level)
  }

  /** For sign-out: forgets captured notifications, widget totals and reminders, and removes posted notifications. */
  @ReactMethod
  fun clearDeviceData() {
    synchronized(PaisaNotificationListener.LOCK) {
      ctx.getSharedPreferences(PaisaNotificationListener.PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }
    val sp = ctx.getSharedPreferences(PaisaWidgetProvider.PREFS, Context.MODE_PRIVATE)
    val alerts = sp.getBoolean("txnNotify", true)
    // "signedOut" stops payment capture until the app shows totals for a signed-in user again.
    // Screenshot blocking goes back to its default (on) for whoever signs in next.
    sp.edit().clear().putBoolean("txnNotify", alerts).putBoolean("signedOut", true).apply()
    PaisaReminders.arm(ctx) // nothing stored any more, so this only cancels
    NotificationManagerCompat.from(ctx).cancelAll()
    PaisaWidgetProvider.refresh(ctx)
  }

  /** Replaces every pending bill reminder and summary. */
  @ReactMethod
  fun scheduleReminders(json: String) {
    try { PaisaReminders.save(ctx, json) } catch (_: Exception) { /* reminders are optional */ }
  }

  /** Saves the report to Downloads, then opens the share sheet for it (Android 10 and newer). */
  @ReactMethod
  fun shareReport(name: String, content: String, mime: String, subject: String, promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw IllegalStateException("Sharing needs Android 10 or newer. Use Save instead.")
      val uri = writeDownload(name, content, mime)
      val send = Intent(Intent.ACTION_SEND).setType(mime)
        .putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_SUBJECT, subject)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      send.clipData = ClipData.newRawUri(name, uri)
      ctx.startActivity(Intent.createChooser(send, subject).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
      promise.resolve("Downloads/Paisa/$name")
    } catch (e: Exception) {
      promise.reject("E_SHARE", e.message, e)
    }
  }

  @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
  private fun writeDownload(name: String, content: String, mime: String): Uri {
    val values = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, name)
      put(MediaStore.Downloads.MIME_TYPE, mime)
      put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Paisa")
    }
    val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("Could not create file")
    ctx.contentResolver.openOutputStream(uri)?.use { it.write(content.toByteArray(Charsets.UTF_8)) }
    return uri
  }

  /** Saves a report into the public Downloads folder and returns where it went. */
  @ReactMethod
  fun saveReport(name: String, content: String, mime: String, promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        writeDownload(name, content, mime)
        promise.resolve("Downloads/Paisa/$name")
      } else {
        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Paisa").apply { mkdirs() }
        File(dir, name).writeText(content, Charsets.UTF_8)
        promise.resolve("Downloads/Paisa/$name")
      }
    } catch (e: Exception) {
      promise.reject("E_REPORT", e.message, e)
    }
  }

  @ReactMethod
  fun isNotificationAccessEnabled(promise: Promise) {
    promise.resolve(NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.packageName))
  }

  @ReactMethod
  fun openNotificationAccessSettings() {
    val i = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    ctx.startActivity(i)
  }

  /** Returns payment-app notifications captured since the last call, and clears the buffer. */
  @ReactMethod
  fun drainNotifications(promise: Promise) {
    try {
      val sp = ctx.getSharedPreferences(PaisaNotificationListener.PREFS, Context.MODE_PRIVATE)
      val out = Arguments.createArray()
      synchronized(PaisaNotificationListener.LOCK) {
        val arr = JSONArray(sp.getString(PaisaNotificationListener.KEY, "[]"))
        for (i in 0 until arr.length()) {
          val o = arr.getJSONObject(i)
          val m = Arguments.createMap()
          m.putString("id", o.getString("id"))
          m.putString("pkg", o.getString("pkg"))
          m.putString("title", o.optString("title"))
          m.putString("text", o.optString("text"))
          m.putDouble("postedAt", o.getLong("postedAt").toDouble())
          out.pushMap(m)
        }
        sp.edit().putString(PaisaNotificationListener.KEY, "[]").apply()
      }
      promise.resolve(out)
    } catch (e: Exception) {
      promise.reject("E_NTF", e.message, e)
    }
  }
}
