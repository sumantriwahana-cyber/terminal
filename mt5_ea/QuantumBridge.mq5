//+------------------------------------------------------------------+
//| QUANTUM AI Broker Trading Terminal — MT5 Expert Advisor Bridge  |
//| Polls the QUANTUM backend over HTTPS (WebRequest), executes      |
//| commands inside MT5 via CTrade with full pre-trade validation,   |
//| and reports the broker retcode back. MT5 cannot accept inbound   |
//| connections, hence the polling transport.                        |
//|                                                                  |
//| Setup (Windows VPS):                                             |
//|  1. Tools > Options > Expert Advisors > allow WebRequest for    |
//|     the backend URL (https://your-backend/bridge/...).           |
//|  2. Attach to any chart, set BackendUrl + BridgeToken inputs.    |
//|  3. Enable Algo Trading. Verify with a DEMO account first.       |
//|                                                                  |
//| Safety: pre-trade checks (symbol, volume step/min/max, stop &    |
//| freeze level, spread cap, filling mode) run BEFORE every order.  |
//| The EA never retries a timed-out order blindly; it reports the   |
//| outcome to the backend for reconciliation.                       |
//+------------------------------------------------------------------+
#property strict
#include <Trade\Trade.mqh>

input string InpBackendUrl   = "https://localhost:8000/api/v1/bridge"; // Backend bridge base URL
input string InpBridgeToken  = "CHANGE_ME";                            // X-Bridge-Token (backend BRIDGE_TOKEN)
input int    InpPollSeconds  = 2;                                      // Poll interval (seconds)
input int    InpMaxSpreadPts = 300;                                    // Reject if spread > this many points
input long   InpMagicNumber  = 20250005;                               // Magic number for QUANTUM orders

CTrade trade;
string g_lastError = "";

//------------ JSON helpers (minimal, field-specific; no external lib) ------------
string JsonStr(const string json, const string key, const string def="")
  {
   string pat = "\"" + key + "\":";
   int p = StringFind(json, pat);
   if(p < 0) return def;
   int s = p + StringLen(pat);
   int e = StringFind(json, "\"", s);
   if(e < 0) return def;
   return StringSubstr(json, s, e - s);
  }
double JsonNum(const string json, const string key, const double def=0.0)
  {
   string pat = "\"" + key + "\":";
   int p = StringFind(json, pat);
   if(p < 0) return def;
   int s = p + StringLen(pat);
   return StringToDouble(StringSubstr(json, s, 32));
  }
string JsonEscape(const string s)
  {
   string r = s;
   StringReplace(r, "\\", "\\\\"); StringReplace(r, "\"", "\\\"");
   return r;
  }

//------------ HTTP via WebRequest ----------------------------------------------
bool HttpPost(const string path, const string body, string &response)
  {
   uchar data[]; StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   string headers = "Content-Type: application/json\r\nX-Bridge-Token: " + InpBridgeToken + "\r\n";
   uchar result[]; string respHeaders;
   ResetLastError();
   int code = WebRequest("POST", InpBackendUrl + path, headers, 10000, data, result, respHeaders);
   if(code == -1)
     {
      g_lastError = StringFormat("WebRequest POST %s failed, err=%d (%s)", path, GetLastError(),
                                 "URL must be in Tools>Options>Expert Advisors allow-list");
      return false;
     }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return (code >= 200 && code < 300);
  }

bool HttpGet(const string path, string &response)
  {
   uchar result[]; string respHeaders;
   string headers = "X-Bridge-Token: " + InpBridgeToken + "\r\n";
   ResetLastError();
   int code = WebRequest("GET", InpBackendUrl + path, headers, 10000, NULL, result, respHeaders);
   if(code == -1)
     {
      g_lastError = StringFormat("WebRequest GET %s failed, err=%d", path, GetLastError());
      return false;
     }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return (code >= 200 && code < 300);
  }

//------------ Pre-trade validation ----------------------------------------------
bool ValidateSymbol(const string symbol, const double volume, const double sl, const double tp,
                    const double refPrice, string &why)
  {
   if(!SymbolSelect(symbol, true)) { why = "Symbol not selected/available: " + symbol; return false; }
   MqlTick tick; if(!SymbolInfoTick(symbol, tick)) { why = "No tick for " + symbol; return false; }
   long tradeMode = 0;
   if(!SymbolInfoInteger(symbol, SYMBOL_TRADE_MODE, tradeMode) || tradeMode == SYMBOL_TRADE_MODE_DISABLED)
     { why = "Trading disabled for " + symbol; return false; }
   double volMin = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double volMax = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double volStep = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   if(volume < volMin || volume > volMax) { why = StringFormat("Volume %.4f outside [%.4f, %.4f]", volume, volMin, volMax); return false; }
   double snapped = MathFloor(volume / volStep) * volStep;
   if(MathAbs(snapped - volume) > 1e-9) { why = "Volume not aligned to volume step"; return false; }
   long digits = SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double point = SymbolInfoDouble(symbol, SYMBOL_POINT);
   long stopLevel = SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL);
   long freezeLevel = SymbolInfoInteger(symbol, SYMBOL_TRADE_FREEZE_LEVEL);
   double minDist = MathMax(stopLevel, freezeLevel) * point;
   if(sl > 0 && MathAbs(refPrice - sl) < minDist) { why = "SL inside stop/freeze level"; return false; }
   if(tp > 0 && MathAbs(refPrice - tp) < minDist) { why = "TP inside stop/freeze level"; return false; }
   double spreadPts = (tick.ask - tick.bid) / point;
   if(spreadPts > InpMaxSpreadPts) { why = StringFormat("Spread %.0f pts > cap %d", spreadPts, InpMaxSpreadPts); return false; }
   return true;
  }

void SelectFilling(const string symbol)
  {
   long fm = SymbolInfoInteger(symbol, SYMBOL_FILLING_MODE);
   if((fm & SYMBOL_FILLING_FOK) == SYMBOL_FILLING_FOK) trade.SetTypeFillingBySymbol(symbol);
  }

//------------ Telemetry ----------------------------------------------------------
void PushTelemetry()
  {
   MqlAccountInfo acc;
   string posJson = "[", sep = "";
   for(int i = 0; i < PositionsTotal(); i++)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || !PositionSelectByTicket(ticket)) continue;
      posJson += sep + StringFormat(
        "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"type\":%d,\"volume\":%.2f,"
        "\"price_open\":%.5f,\"price_current\":%.5f,\"sl\":%.5f,\"tp\":%.5f,\"profit\":%.2f}",
        ticket, PositionGetString(POSITION_SYMBOL), (int)PositionGetInteger(POSITION_TYPE),
        PositionGetDouble(POSITION_VOLUME), PositionGetDouble(POSITION_PRICE_OPEN),
        PositionGetDouble(POSITION_PRICE_CURRENT), PositionGetDouble(POSITION_SL),
        PositionGetDouble(POSITION_TP), PositionGetDouble(POSITION_PROFIT));
      sep = ",";
     }
   posJson += "]";
   string body = StringFormat(
     "{\"account\":{\"login\":\"%I64d\",\"company\":\"%s\",\"currency\":\"%s\","
     "\"balance\":%.2f,\"equity\":%.2f,\"margin\":%.2f,\"margin_free\":%.2f,\"margin_level\":%.2f,"
     "\"leverage\":%d},\"positions\":%s,\"ticks\":{}}",
     AccountInfoInteger(ACCOUNT_LOGIN), JsonEscape(AccountInfoString(ACCOUNT_COMPANY)),
     AccountInfoString(ACCOUNT_CURRENCY),
     AccountInfoDouble(ACCOUNT_BALANCE), AccountInfoDouble(ACCOUNT_EQUITY),
     AccountInfoDouble(ACCOUNT_MARGIN), AccountInfoDouble(ACCOUNT_MARGIN_FREE),
     AccountInfoDouble(ACCOUNT_MARGIN_LEVEL), (int)AccountInfoInteger(ACCOUNT_LEVERAGE), posJson);
   string resp;
   if(!HttpPost("/telemetry", body, resp)) Print(g_lastError);
  }

//------------ Command execution ---------------------------------------------------
void ReportResult(const string commandId, const string status, const uint retcode,
                  const string comment, const ulong orderId, const ulong dealId, const double fillPrice)
  {
   string body = StringFormat(
     "{\"command_id\":\"%s\",\"status\":\"%s\",\"retcode\":%u,\"comment\":\"%s\","
     "\"broker_order_id\":\"%I64u\",\"broker_deal_id\":\"%I64u\",\"fill_price\":%.5f}",
     commandId, status, retcode, JsonEscape(comment), orderId, dealId, fillPrice);
   string resp;
   if(!HttpPost("/results", body, resp)) Print("Failed to report result: ", g_lastError);
  }

void ExecuteCommand(const string cmdJson)
  {
   string cid    = JsonStr(cmdJson, "command_id");
   string action = JsonStr(cmdJson, "action");   // MARKET | LIMIT | CLOSE | MODIFY | CANCEL
   string symbol = JsonStr(cmdJson, "symbol");
   string side   = JsonStr(cmdJson, "side");
   double volume = JsonNum(cmdJson, "volume");
   double price  = JsonNum(cmdJson, "price");
   double sl     = JsonNum(cmdJson, "sl");
   double tp     = JsonNum(cmdJson, "tp");
   string ticket = JsonStr(cmdJson, "ticket");

   trade.SetExpertMagicNumber(InpMagicNumber);
   trade.SetDeviationInPoints(30);

   if(action == "CLOSE" || action == "MODIFY" || action == "CANCEL")
     {
      ulong t = (ulong)StringToInteger(ticket);
      bool ok = false; uint rc = 0; string cmt = "";
      if(action == "CLOSE")        ok = trade.PositionClose(t);
      else if(action == "MODIFY")  ok = trade.PositionModify(t, sl, tp);
      else                         ok = trade.OrderDelete(t);
      rc = trade.ResultRetcode(); cmt = trade.ResultRetcodeDescription();
      ReportResult(cid, ok ? "CONFIRMED" : "REJECTED", rc, cmt,
                   trade.ResultOrder(), trade.ResultDeal(), trade.ResultPrice());
      return;
     }

   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick))
     { ReportResult(cid, "REJECTED", 0, "No tick available", 0, 0, 0); return; }
   double ref = (action == "MARKET") ? ((side == "BUY") ? tick.ask : tick.bid) : price;
   string why;
   if(!ValidateSymbol(symbol, volume, sl, tp, ref, why))
     { ReportResult(cid, "REJECTED", 0, why, 0, 0, 0); return; }

   SelectFilling(symbol);
   bool ok = false;
   if(action == "MARKET" && side == "BUY")       ok = trade.Buy(volume, symbol, 0.0, sl, tp, "QUANTUM-AUTO");
   else if(action == "MARKET" && side == "SELL") ok = trade.Sell(volume, symbol, 0.0, sl, tp, "QUANTUM-AUTO");
   else if(action == "BUY_LIMIT")                ok = trade.BuyLimit(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, "QUANTUM");
   else if(action == "SELL_LIMIT")               ok = trade.SellLimit(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, "QUANTUM");
   else if(action == "BUY_STOP")                 ok = trade.BuyStop(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, "QUANTUM");
   else if(action == "SELL_STOP")                ok = trade.SellStop(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, "QUANTUM");
   else { ReportResult(cid, "REJECTED", 0, "Unknown action: " + action, 0, 0, 0); return; }

   uint rc = trade.ResultRetcode();
   // Broker-confirmed only: 10008 (placed) / 10009 (executed) count as confirmed.
   bool confirmed = ok && (rc == TRADE_RETCODE_PLACED || rc == TRADE_RETCODE_DONE ||
                           rc == TRADE_RETCODE_DONE_PARTIAL);
   ReportResult(cid, confirmed ? "CONFIRMED" : "REJECTED", rc,
                trade.ResultRetcodeDescription(), trade.ResultOrder(), trade.ResultDeal(), trade.ResultPrice());
  }

void PollCommands()
  {
   string resp;
   if(!HttpGet("/commands?limit=5", resp)) { Print(g_lastError); return; }
   // Commands arrive as one JSON object per line in our polling protocol:
   // backend returns {"commands":[{...},{...}]} — split top-level objects simply.
   int start = StringFind(resp, "{", StringFind(resp, "\"commands\""));
   while(start >= 0 && start < StringLen(resp))
     {
      int depth = 0, end = -1;
      for(int i = start; i < StringLen(resp); i++)
        {
         ushort ch = StringGetCharacter(resp, i);
         if(ch == '{') depth++;
         else if(ch == '}') { depth--; if(depth == 0) { end = i; break; } }
        }
      if(end < 0) break;
      ExecuteCommand(StringSubstr(resp, start, end - start + 1));
      start = StringFind(resp, "{", end + 1);
     }
  }

//------------ Lifecycle -------------------------------------------------------------
int OnInit()
  {
   if(InpBridgeToken == "" || InpBridgeToken == "CHANGE_ME")
     { Print("QUANTUM Bridge: set InpBridgeToken (backend BRIDGE_TOKEN). NOT CONNECTED."); return INIT_PARAMETERS_INCORRECT; }
   if(!MQLInfoInteger(MQL_TRADE_ALLOWED)) { Print("QUANTUM Bridge: Algo Trading NOT allowed on this terminal."); return INIT_PARAMETERS_INCORRECT; }
   EventSetTimer(InpPollSeconds);
   PushTelemetry();
   Print("QUANTUM Bridge initialized. Polling ", InpBackendUrl);
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer()
  {
   PushTelemetry();
   PollCommands();
  }
//+------------------------------------------------------------------+
