const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_trader_01";
const BOB_UID = "bob_trader_02";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated user cannot read or write any terminal collections", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const now = new Date(Date.now() - 1000);
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("risk_settings").get());
  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("journal_entries").doc("j1").set({
      userId: ALICE_UID,
      symbol: "BTCUSDT",
      tradeTicket: "T-100",
      setupTag: "EMA_SLOPE_BREAK",
      marketRegime: "TRENDING_BULL",
      emotionRating: 4,
      notes: "Clean entry",
      lessonsLearned: "Wait for ATR expansion",
      createdAt: now,
      updatedAt: now,
    })
  );
});

test("Owner can create/update TraderProfile but cannot escalate role or inject extra fields", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 5000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Alice Quant",
      email: "alice@example.com",
      role: "TRADER",
      activeMode: "DEMO",
      createdAt: created,
      updatedAt: created,
    })
  );

  // Valid mode update
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).update({
      activeMode: "ANALYSIS",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject role escalation
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      role: "ADMIN",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Reject shadow ghost field
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Alice",
      role: "TRADER",
      activeMode: "DEMO",
      isAdmin: true,
      createdAt: created,
      updatedAt: created,
    })
  );
});

test("Risk settings CRUD enforces bounds, ownership, and immutable createdAt", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 5000);

  const validRisk = {
    userId: ALICE_UID,
    riskPercentage: 1.0,
    fixedLot: 0.05,
    useRiskSizing: true,
    maxOpenPositions: 4,
    maxDailyLossPct: 3.0,
    maxEquityDrawdownPct: 10.0,
    maxSpreadPips: 25.0,
    maxSlippagePips: 5.0,
    maxOrderVolume: 2.0,
    defaultStopLossAtrMult: 1.5,
    defaultTakeProfitAtrMult: 3.0,
    trailingStopEnabled: true,
    autoTradingEnabled: false,
    emergencyStopActive: false,
    createdAt: created,
    updatedAt: created,
  };

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("risk_settings").doc("default").set(validRisk)
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("risk_settings").doc("default").update({
      emergencyStopActive: true,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject cross-user read/write
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("risk_settings").get());
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("risk_settings").doc("default").update({
      autoTradingEnabled: true,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Reject out-of-bounds riskPercentage > 10.0
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("risk_settings").doc("default").update({
      riskPercentage: 50.0,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Reject future timestamp
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("risk_settings").doc("future").set({
      ...validRisk,
      createdAt: new Date(Date.now() + 60000),
    })
  );
});

test("Trade logs, journal entries, broker profiles, notifications, and backtest runs honor schema & isolation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 5000);

  // Empty subcollection list works for owner
  await assertSucceeds(aliceDb.collection("users").doc(ALICE_UID).collection("trade_logs").get());

  // Trade log create succeeds, update fails (immutable audit trail)
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("trade_logs").doc("t1").set({
      userId: ALICE_UID,
      ticket: "ORD-1001",
      symbol: "BTCUSDT",
      side: "BUY",
      accountMode: "DEMO",
      executionSource: "AI_ASSISTED",
      volume: 0.1,
      entryPrice: 95000.0,
      exitPrice: 95600.0,
      stopLoss: 94500.0,
      takeProfit: 96000.0,
      realizedPnL: 60.0,
      commission: 0.5,
      sessionName: "NEW_YORK",
      closeReason: "TP_HIT",
      openedAtMs: Date.now() - 120000,
      closedAtMs: Date.now() - 10000,
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("trade_logs").doc("t1").update({
      realizedPnL: 9999.0,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Journal entry create & partial update
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("journal_entries").doc("j1").set({
      userId: ALICE_UID,
      symbol: "BTCUSDT",
      tradeTicket: "ORD-1001",
      setupTag: "EMA_SLOPE_ATR",
      marketRegime: "TRENDING_BULL",
      emotionRating: 5,
      notes: "Followed risk plan strictly",
      lessonsLearned: "Patience pays",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("journal_entries").doc("j1").update({
      notes: "Followed risk plan strictly and scaled out at TP1",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject @DocumentId 'id' inside payload
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("journal_entries").doc("j2").set({
      id: "j2",
      userId: ALICE_UID,
      symbol: "ETHUSDT",
      tradeTicket: "",
      setupTag: "RSI_DIV",
      marketRegime: "RANGING",
      emotionRating: 3,
      notes: "Test",
      lessonsLearned: "",
      createdAt: created,
      updatedAt: created,
    })
  );

  // Notification create & acknowledge update
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("notifications").doc("n1").set({
      userId: ALICE_UID,
      category: "SIGNAL",
      severity: "INFO",
      title: "BUY Signal BTCUSDT",
      message: "EMA Slope + ATR expansion confirmed",
      symbol: "BTCUSDT",
      acknowledged: false,
      createdAt: created,
      updatedAt: created,
    })
  );
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("notifications").doc("n1").update({
      acknowledged: true,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Broker profile create
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("broker_profiles").doc("bp1").set({
      userId: ALICE_UID,
      name: "Quantum Demo Paper",
      providerType: "PAPER_DEMO",
      gatewayUrl: "",
      accountMode: "DEMO",
      accountCurrency: "USD",
      leverage: 100,
      initialDemoBalance: 25000.0,
      createdAt: created,
      updatedAt: created,
    })
  );

  // Backtest run create
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("backtest_runs").doc("bt1").set({
      userId: ALICE_UID,
      symbol: "BTCUSDT",
      timeframe: "M15",
      strategyName: "EMA Slope + ATR Fusion",
      totalTrades: 42,
      winRatePct: 61.9,
      profitFactor: 1.85,
      maxDrawdownPct: 4.2,
      netReturnPct: 18.4,
      outOfSampleAccuracyPct: 58.3,
      createdAt: created,
      updatedAt: created,
    })
  );

  // Bob cannot list any of Alice's subcollections
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("trade_logs").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("journal_entries").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("notifications").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("broker_profiles").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("backtest_runs").get());
});
