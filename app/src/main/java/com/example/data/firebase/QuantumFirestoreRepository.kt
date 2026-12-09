package com.example.data.firebase

import android.content.Context
import com.example.R
import com.google.firebase.Firebase
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await

class QuantumFirestoreRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    constructor(context: Context) : this(
        FirebaseFirestore.getInstance(
            context.applicationContext.getString(R.string.firestore_database_id)
        )
    )

    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("User must be signed in with Google before accessing Firestore.")
    }

    private fun <T> safeSubcollectionFlow(
        uid: String,
        path: String,
        upstream: Flow<T>
    ): Flow<T> = upstream.catch { error ->
        val firestoreError = generateSequence(error) { it.cause }
            .filterIsInstance<FirebaseFirestoreException>()
            .firstOrNull()
        if (firestoreError == null && error is CancellationException) throw error
        val exceptionToLog = firestoreError ?: (error as? Exception)
        if (exceptionToLog != null && auth.currentUser?.uid == uid) {
            handleFirestoreError(exceptionToLog, OperationType.LIST, path)
        }
        throw error
    }

    suspend fun ensureTraderProfile(displayName: String, email: String): Result<TraderProfile> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Unauthenticated"))
        val path = "users/$uid"
        return try {
            val docRef = db.collection("users").document(uid)
            val snap = docRef.get().await()
            if (snap.exists()) {
                val existing = snap.toObject(
                    TraderProfile::class.java,
                    DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                ) ?: TraderProfile(userId = uid, displayName = displayName, email = email)
                Result.success(existing)
            } else {
                val safeName = displayName.trim().take(80).ifBlank { "Quantum Trader" }
                val payload = mapOf(
                    "userId" to uid,
                    "displayName" to safeName,
                    "email" to email.trim().take(120),
                    "role" to "TRADER",
                    "activeMode" to "ANALYSIS",
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                docRef.set(payload).await()
                Result.success(
                    TraderProfile(
                        id = uid,
                        userId = uid,
                        displayName = safeName,
                        email = email,
                        role = "TRADER",
                        activeMode = "ANALYSIS"
                    )
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun updateTradingMode(userId: String, mode: String): Result<Unit> {
        val path = "users/$userId"
        return try {
            val uid = requireUserId()
            check(uid == userId) { "Signed-in user changed; refusing cross-user write." }
            require(mode in listOf("ANALYSIS", "DEMO", "LIVE")) { "Invalid trading mode: $mode" }
            db.collection("users").document(uid).update(
                mapOf(
                    "activeMode" to mode,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    fun observeRiskSettings(userId: String): Flow<RiskSettingsDoc> = flow {
        val uid = requireUserId()
        check(uid == userId)
        val path = "users/$uid/risk_settings/default"
        val ref = db.collection("users").document(uid)
            .collection("risk_settings").document("default")
        emitAll(
            ref.snapshots()
                .map { snap ->
                    if (snap.exists()) {
                        snap.toObject(
                            RiskSettingsDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        ) ?: RiskSettingsDoc(id = "default", userId = uid)
                    } else {
                        RiskSettingsDoc(id = "default", userId = uid)
                    }
                }
                .catch { error ->
                    val firestoreError = generateSequence(error) { it.cause }
                        .filterIsInstance<FirebaseFirestoreException>()
                        .firstOrNull()
                    if (firestoreError == null && error is CancellationException) throw error
                    val exceptionToLog = firestoreError ?: (error as? Exception)
                    if (exceptionToLog != null && auth.currentUser?.uid == uid) {
                        handleFirestoreError(exceptionToLog, OperationType.GET, path)
                    }
                    throw error
                }
        )
    }

    suspend fun saveRiskSettings(userId: String, settings: RiskSettingsDoc): Result<Unit> {
        val path = "users/$userId/risk_settings/default"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            val ref = db.collection("users").document(uid)
                .collection("risk_settings").document("default")
            val existing = ref.get().await()
            if (existing.exists()) {
                ref.update(settings.toUpdateMap()).await()
            } else {
                ref.set(settings.toCreateMap(uid)).await()
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    fun observeBrokerProfiles(userId: String): Flow<List<BrokerProfileDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId)
        val path = "users/$uid/broker_profiles"
        emitAll(
            safeSubcollectionFlow(
                uid,
                path,
                db.collection("users").document(uid).collection("broker_profiles")
                    .snapshots()
                    .map { snap ->
                        snap.toObjects(
                            BrokerProfileDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        )
                    }
            )
        )
    }

    suspend fun saveBrokerProfile(userId: String, profile: BrokerProfileDoc): Result<String> {
        val docId = profile.id.ifBlank { "profile_${System.currentTimeMillis()}" }
        val path = "users/$userId/broker_profiles/$docId"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            val ref = db.collection("users").document(uid)
                .collection("broker_profiles").document(docId)
            val snap = ref.get().await()
            if (snap.exists()) {
                ref.update(profile.toUpdateMap()).await()
            } else {
                ref.set(profile.toCreateMap(uid)).await()
            }
            Result.success(docId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    fun observeTradeLogs(userId: String): Flow<List<TradeLogDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId)
        val path = "users/$uid/trade_logs"
        emitAll(
            safeSubcollectionFlow(
                uid,
                path,
                db.collection("users").document(uid).collection("trade_logs")
                    .orderBy("closedAtMs", Query.Direction.DESCENDING)
                    .snapshots()
                    .map { snap ->
                        snap.toObjects(
                            TradeLogDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        )
                    }
            )
        )
    }

    suspend fun recordClosedTrade(userId: String, trade: TradeLogDoc): Result<Unit> {
        val safeTicket = trade.ticket.replace(Regex("[^a-zA-Z0-9_\\-]"), "_")
            .ifBlank { "trade_${System.currentTimeMillis()}" }
        val path = "users/$userId/trade_logs/$safeTicket"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            val openedAt = trade.openedAtMs.coerceAtLeast(1L)
            val closedAt = trade.closedAtMs.coerceAtLeast(openedAt)
            val payload = mapOf(
                "userId" to uid,
                "ticket" to trade.ticket.take(64).ifBlank { safeTicket },
                "symbol" to trade.symbol.take(24),
                "side" to trade.side,
                "accountMode" to trade.accountMode,
                "executionSource" to trade.executionSource,
                "volume" to trade.volume.coerceIn(0.0001, 10000.0),
                "entryPrice" to trade.entryPrice.coerceAtLeast(0.00001),
                "exitPrice" to trade.exitPrice.coerceAtLeast(0.00001),
                "stopLoss" to trade.stopLoss.coerceAtLeast(0.0),
                "takeProfit" to trade.takeProfit.coerceAtLeast(0.0),
                "realizedPnL" to trade.realizedPnL,
                "commission" to trade.commission.coerceAtLeast(0.0),
                "sessionName" to trade.sessionName.take(32).ifBlank { "GLOBAL" },
                "closeReason" to trade.closeReason.take(64).ifBlank { "MANUAL" },
                "openedAtMs" to openedAt,
                "closedAtMs" to closedAt,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            db.collection("users").document(uid)
                .collection("trade_logs").document(safeTicket)
                .set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    fun observeJournalEntries(userId: String): Flow<List<JournalEntryDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId)
        val path = "users/$uid/journal_entries"
        emitAll(
            safeSubcollectionFlow(
                uid,
                path,
                db.collection("users").document(uid).collection("journal_entries")
                    .snapshots()
                    .map { snap ->
                        snap.toObjects(
                            JournalEntryDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        ).sortedByDescending { it.createdAt ?: Timestamp(0, 0) }
                    }
            )
        )
    }

    suspend fun addJournalEntry(userId: String, entry: JournalEntryDoc): Result<Unit> {
        val path = "users/$userId/journal_entries"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            val notes = entry.notes.trim().take(2000)
            require(notes.isNotEmpty()) { "Journal notes cannot be empty" }
            val docRef = db.collection("users").document(uid)
                .collection("journal_entries").document()
            val payload = mapOf(
                "userId" to uid,
                "symbol" to entry.symbol.trim().take(24).ifBlank { "BTCUSDT" },
                "tradeTicket" to entry.tradeTicket.trim().take(64),
                "setupTag" to entry.setupTag.trim().take(40).ifBlank { "GENERAL" },
                "marketRegime" to entry.marketRegime.trim().take(40).ifBlank { "UNKNOWN" },
                "emotionRating" to entry.emotionRating.coerceIn(1L, 5L),
                "notes" to notes,
                "lessonsLearned" to entry.lessonsLearned.trim().take(1000),
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            docRef.set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteJournalEntry(userId: String, entryId: String): Result<Unit> {
        val path = "users/$userId/journal_entries/$entryId"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            require(entryId.isNotBlank())
            db.collection("users").document(uid)
                .collection("journal_entries").document(entryId)
                .delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    fun observeNotifications(userId: String): Flow<List<TerminalNotificationDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId)
        val path = "users/$uid/notifications"
        emitAll(
            safeSubcollectionFlow(
                uid,
                path,
                db.collection("users").document(uid).collection("notifications")
                    .snapshots()
                    .map { snap ->
                        snap.toObjects(
                            TerminalNotificationDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        ).sortedByDescending { it.createdAt ?: Timestamp(0, 0) }
                    }
            )
        )
    }

    suspend fun addNotification(
        userId: String,
        category: String,
        severity: String,
        title: String,
        message: String,
        symbol: String = ""
    ): Result<Unit> {
        val path = "users/$userId/notifications"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            val safeCategory = if (category in listOf("SIGNAL", "EXECUTION", "RISK", "CONNECTION")) category else "SIGNAL"
            val safeSeverity = if (severity in listOf("INFO", "WARNING", "CRITICAL")) severity else "INFO"
            val docRef = db.collection("users").document(uid)
                .collection("notifications").document()
            val payload = mapOf(
                "userId" to uid,
                "category" to safeCategory,
                "severity" to safeSeverity,
                "title" to title.trim().take(100).ifBlank { "Terminal Alert" },
                "message" to message.trim().take(500).ifBlank { "Alert triggered" },
                "symbol" to symbol.trim().take(24),
                "acknowledged" to false,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            docRef.set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun acknowledgeNotification(userId: String, notifId: String): Result<Unit> {
        val path = "users/$userId/notifications/$notifId"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            db.collection("users").document(uid)
                .collection("notifications").document(notifId)
                .update(
                    mapOf(
                        "acknowledged" to true,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    fun observeBacktestRuns(userId: String): Flow<List<BacktestRunDoc>> = flow {
        val uid = requireUserId()
        check(uid == userId)
        val path = "users/$uid/backtest_runs"
        emitAll(
            safeSubcollectionFlow(
                uid,
                path,
                db.collection("users").document(uid).collection("backtest_runs")
                    .snapshots()
                    .map { snap ->
                        snap.toObjects(
                            BacktestRunDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        ).sortedByDescending { it.createdAt ?: Timestamp(0, 0) }
                    }
            )
        )
    }

    suspend fun saveBacktestRun(userId: String, run: BacktestRunDoc): Result<Unit> {
        val path = "users/$userId/backtest_runs"
        return try {
            val uid = requireUserId()
            check(uid == userId)
            val docRef = db.collection("users").document(uid)
                .collection("backtest_runs").document()
            val payload = mapOf(
                "userId" to uid,
                "symbol" to run.symbol.take(24),
                "timeframe" to run.timeframe.take(10),
                "strategyName" to run.strategyName.take(64),
                "totalTrades" to run.totalTrades.coerceAtLeast(0L),
                "winRatePct" to run.winRatePct.coerceIn(0.0, 100.0),
                "profitFactor" to run.profitFactor.coerceAtLeast(0.0),
                "maxDrawdownPct" to run.maxDrawdownPct.coerceIn(0.0, 100.0),
                "netReturnPct" to run.netReturnPct,
                "outOfSampleAccuracyPct" to run.outOfSampleAccuracyPct.coerceIn(0.0, 100.0),
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            docRef.set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }
}
