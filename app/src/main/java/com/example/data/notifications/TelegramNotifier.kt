package com.example.data.notifications

import android.util.Log
import com.example.data.security.CredentialVault
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class TelegramNotifier(
    private val vault: CredentialVault,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()
) {
    fun isConfigured(): Boolean =
        vault.hasSecret(CredentialVault.KEY_TELEGRAM_BOT_TOKEN) &&
            vault.hasSecret(CredentialVault.KEY_TELEGRAM_CHAT_ID)

    suspend fun sendAlert(title: String, message: String): Result<Unit> = withContext(Dispatchers.IO) {
        val botToken = vault.readSecret(CredentialVault.KEY_TELEGRAM_BOT_TOKEN)
        val chatId = vault.readSecret(CredentialVault.KEY_TELEGRAM_CHAT_ID)
        if (botToken.isBlank() || chatId.isBlank()) {
            return@withContext Result.failure(IllegalStateException("Telegram bot not configured"))
        }
        try {
            val url = "https://api.telegram.org/bot$botToken/sendMessage"
            val payload = JSONObject().apply {
                put("chat_id", chatId)
                put("text", "⚡ QUANTUM AI TERMINAL\n$title\n$message")
            }.toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder().url(url).post(payload).build()
            client.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) Result.success(Unit)
                else Result.failure(IllegalStateException("Telegram HTTP ${resp.code}"))
            }
        } catch (e: Exception) {
            Log.w("TelegramNotifier", "Failed to send Telegram alert: ${e.message}")
            Result.failure(e)
        }
    }
}
