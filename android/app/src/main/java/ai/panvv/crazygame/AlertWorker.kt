package ai.panvv.crazygame

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

class AlertWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val store = CrazyGameStore(applicationContext)
        val state = runCatching { JSONObject(store.readState()) }.getOrElse {
            return Result.success()
        }
        val alerts = state.optJSONArray("alerts") ?: JSONArray()
        val instruments = state.optJSONArray("instruments") ?: JSONArray()
        val instrumentById = buildMap {
            for (index in 0 until instruments.length()) {
                val instrument = instruments.optJSONObject(index) ?: continue
                put(instrument.optInt("id"), instrument)
            }
        }
        val now = Instant.now()
        val hits = state.optJSONArray("alert_hits") ?: JSONArray().also {
            state.put("alert_hits", it)
        }
        for (index in 0 until alerts.length()) {
            val rule = alerts.optJSONObject(index) ?: continue
            if (!rule.optBoolean("enabled", true)) continue
            val instrument = instrumentById[rule.optInt("instrument_id")] ?: continue
            if (rule.optBoolean("market_hours_only", true) &&
                !isMarketOpen(instrument.optString("market"), now)
            ) continue
            val lastTriggered = rule.optString("last_triggered_at")
                .takeIf { it.isNotBlank() }
                ?.let { runCatching { Instant.parse(it) }.getOrNull() }
            if (rule.optBoolean("once", false) && lastTriggered != null) continue
            if (rule.optBoolean("once_per_day", true) && lastTriggered != null) {
                val zone = marketZone(instrument.optString("market"))
                if (lastTriggered.atZone(zone).toLocalDate() == now.atZone(zone).toLocalDate()) {
                    continue
                }
            } else if (lastTriggered != null) {
                val cooldown = rule.optInt("cooldown_minutes", 30)
                if (now.epochSecond - lastTriggered.epochSecond < cooldown * 60L) continue
            }
            val quote = runCatching { AlertQuotes.fetch(instrument) }.getOrNull() ?: continue
            val observed = if (rule.optString("metric") == "price") {
                quote.optDouble("current_price", Double.NaN)
            } else {
                quote.optDouble("change_pct", Double.NaN)
            }
            if (!observed.isFinite()) continue
            val threshold = rule.optDouble("threshold")
            val matched = if (rule.optString("direction") == "above") {
                observed > threshold
            } else {
                observed < threshold
            }
            if (!matched) continue
            rule.put("last_triggered_at", now.toString())
            if (rule.optBoolean("once", false)) rule.put("enabled", false)
            val hitId = System.currentTimeMillis()
            hits.put(
                JSONObject()
                    .put("id", hitId)
                    .put("rule_id", rule.optInt("id"))
                    .put("instrument_id", instrument.optInt("id"))
                    .put("triggered_at", now.toString())
                    .put("observed_value", observed)
                    .put("snapshot", quote)
            )
            val english = state.optJSONObject("settings")
                ?.optString("language")
                ?.startsWith("en") == true
            val name = instrument.optString("name")
            val symbol = instrument.optString("symbol")
            val price = quote.optDouble("current_price", Double.NaN)
            val change = quote.optDouble("change_pct", Double.NaN)
            val priceText = if (price.isFinite()) String.format("%.2f", price) else "--"
            val changeText = if (change.isFinite()) {
                String.format("%+.2f%%", change)
            } else {
                "--"
            }
            val thresholdText = String.format("%.2f", threshold)
            val isChange = rule.optString("metric") == "change_pct"
            val above = rule.optString("direction") == "above"
            val title = if (english) "$name alert" else "$name 标的提醒"
            val summary = if (english) {
                if (isChange) {
                    if (observed < 0) {
                        "Daily change ${String.format("%.2f", observed)}%"
                    } else {
                        "Daily change +${String.format("%.2f", observed)}%"
                    }
                } else {
                    "Price $priceText, ${if (above) "above" else "below"} threshold $thresholdText"
                }
            } else {
                if (isChange) {
                    if (observed < 0) {
                        "当日跌幅为 ${String.format("%.2f", observed)}%"
                    } else {
                        "当日涨幅为 ${String.format("%.2f", observed)}%"
                    }
                } else {
                    "现价 $priceText，${if (above) "高于" else "低于"}阈值 $thresholdText"
                }
            }
            val relation = if (english) {
                if (above) "above" else "below"
            } else {
                if (above) "高于" else "低于"
            }
            val condition = if (isChange) {
                "$relation $thresholdText%"
            } else {
                "$relation $thresholdText"
            }
            val body = buildString {
                if (rule.optString("name").isNotBlank()) {
                    if (english) {
                        append("**Rule**: ${rule.optString("name")}\n")
                    } else {
                        append("**规则**：${rule.optString("name")}\n")
                    }
                }
                if (english) {
                    append("- Current price: $priceText\n")
                    append("- Daily change: $changeText\n")
                    append("- Trigger: $condition\n")
                    append("- Data: ${quote.optString("freshness").ifBlank { "Quote" }}")
                } else {
                    append("- 现价：$priceText\n")
                    append("- 涨跌幅：$changeText\n")
                    append("- 触发条件：$condition\n")
                    append("- 数据：${quote.optString("freshness").ifBlank { "行情" }}")
                }
            }
            val inbox = state.optJSONArray("inbox") ?: JSONArray().also {
                state.put("inbox", it)
            }
            inbox.put(
                JSONObject()
                    .put("id", hitId)
                    .put("kind", "alert")
                    .put("title", title)
                    .put("summary", summary)
                    .put("body", body)
                    .put("ref_kind", "alert")
                    .put("ref_id", hitId)
                    .put("read_at", JSONObject.NULL)
                    .put("created_at", now.toString())
            )
            val channelIds = rule.optJSONArray("channel_ids") ?: JSONArray()
            val wantsLocal = (0 until channelIds.length()).any {
                channelIds.optInt(it) == LOCAL_CHANNEL_ID
            }
            if (wantsLocal) {
                postNotification(title, summary, hitId, symbol)
            }
            val channels = state.optJSONArray("channels") ?: JSONArray()
            for (channelIndex in 0 until channels.length()) {
                val channel = channels.optJSONObject(channelIndex) ?: continue
                if (!channel.optBoolean("enabled", true)) continue
                val selected = (0 until channelIds.length()).any {
                    channelIds.optInt(it) == channel.optInt("id")
                }
                if (selected && channel.optString("type") != "local") {
                    NotificationSender.send(channel, title, summary)
                }
            }
        }
        store.writeState(state.toString())
        return Result.success()
    }

    private fun marketZone(market: String): ZoneId =
        if (market == "US") ZoneId.of("America/New_York") else ZoneId.of("Asia/Shanghai")

    private fun isMarketOpen(market: String, now: Instant): Boolean {
        val local = now.atZone(marketZone(market))
        if (local.dayOfWeek.value >= 6) return false
        val time = local.toLocalTime()
        return when (market) {
            "US" -> time >= LocalTime.of(9, 30) && time < LocalTime.of(16, 0)
            "HK" -> (time >= LocalTime.of(9, 30) && time < LocalTime.of(12, 0)) ||
                (time >= LocalTime.of(13, 0) && time < LocalTime.of(16, 0))
            else -> (time >= LocalTime.of(9, 30) && time < LocalTime.of(11, 30)) ||
                (time >= LocalTime.of(13, 0) && time < LocalTime.of(15, 0))
        }
    }

    private fun postNotification(
        title: String,
        body: String,
        messageId: Long,
        symbol: String
    ) {
        val manager = applicationContext.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    applicationContext.getString(R.string.notification_channel_name),
                    NotificationManager.IMPORTANCE_DEFAULT
                )
            )
        }
        val notificationId = (messageId and 0x7fffffff).toInt()
        val intent = Intent(applicationContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_MESSAGE_ID, messageId)
        }
        val pendingIntent = PendingIntent.getActivity(
            applicationContext,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
        if (symbol.isNotBlank()) builder.setSubText(symbol)
        manager.notify(notificationId, builder.build())
    }

    companion object {
        const val UNIQUE_NAME = "crazygame-alert-scan"
        const val LOCAL_CHANNEL_ID = 1
        private const val CHANNEL_ID = "crazygame_alerts"
    }
}

internal object AlertQuotes {
    fun fetch(instrument: JSONObject): JSONObject? {
        val symbol = instrument.optString("symbol")
        val market = instrument.optString("market")
        val client = okhttp3.OkHttpClient()
        if (market == "FUND") {
            val request = okhttp3.Request.Builder()
                .url("https://fundgz.1234567.com.cn/js/$symbol.js")
                .header("Referer", "https://fund.eastmoney.com/")
                .build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val text = response.body!!.string()
                val payload = Regex("""jsonpgz\((.*)\)""")
                    .find(text)
                    ?.groupValues
                    ?.getOrNull(1)
                    ?: return null
                val json = JSONObject(payload)
                val current = json.optString("gsz").toDoubleOrNull()
                val previous = json.optString("dwjz").toDoubleOrNull()
                val change = json.optString("gszzl").toDoubleOrNull()
                return JSONObject()
                    .put("current_price", current ?: previous)
                    .put("change_pct", change)
            }
        }
        val prefix = when {
            market == "HK" -> "hk"
            market == "US" -> "us"
            Regex("^[5689]").containsMatchIn(symbol) -> "sh"
            Regex("^[48]").containsMatchIn(symbol) -> "bj"
            else -> "sz"
        }
        val request = okhttp3.Request.Builder()
            .url("https://qt.gtimg.cn/q=$prefix$symbol")
            .header("Referer", "https://gu.qq.com/")
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            val text = response.body!!.bytes().toString(Charsets.UTF_8)
            val value = text.substringAfter("=\"", "").substringBefore("\"")
            val parts = value.split("~")
            if (parts.size < 35) return null
            return JSONObject()
                .put("current_price", parts[3].toDoubleOrNull())
                .put("change_pct", parts[32].toDoubleOrNull())
        }
    }
}
