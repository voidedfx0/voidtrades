// VoidTrades Headway Demo Connector — MARKET DATA + ACCOUNT + CLOSED DEAL HISTORY ONLY
// Demo-only. This version DOES NOT place, modify, or close trades.
#property strict
#property version   "1.20"
#property description "Demo-only Headway account and market-data connector for VoidTrades"

input string IngestURL = "https://voidtrades.vercel.app/api/mt5/ingest";
input string IngestToken = "PASTE_TOKEN_HERE";
input int UpdateEverySeconds = 15;
input bool DemoOnly = true;
input string SymbolsCSV = "XAUUSD,BTCUSD"; // Edit for broker suffixes, e.g. XAUUSDm,BTCUSDm
input int BarsPerTimeframe = 60;

string JsonEscape(string value) {
   StringReplace(value, "\\", "\\\\");
   StringReplace(value, "\"", "\\\"");
   StringReplace(value, "\r", "");
   StringReplace(value, "\n", " ");
   return value;
}

string Num(double value, int digits=8) {
   if(!MathIsValidNumber(value)) return "null";
   return DoubleToString(value, digits);
}

string BuildPositions() {
   string out = "[";
   bool first = true;
   for(int i = PositionsTotal() - 1; i >= 0; i--) {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!first) out += ",";
      first = false;
      string type = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "BUY" : "SELL";
      out += StringFormat(
         "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"type\":\"%s\",\"volume\":%s,\"openPrice\":%s,\"profit\":%s,\"stopLoss\":%s,\"takeProfit\":%s}",
         ticket, JsonEscape(PositionGetString(POSITION_SYMBOL)), type,
         Num(PositionGetDouble(POSITION_VOLUME), 2),
         Num(PositionGetDouble(POSITION_PRICE_OPEN), 8),
         Num(PositionGetDouble(POSITION_PROFIT), 2),
         Num(PositionGetDouble(POSITION_SL), 8),
         Num(PositionGetDouble(POSITION_TP), 8)
      );
   }
   return out + "]";
}

string BuildClosedDeals() {
   MqlDateTime nowParts;
   TimeToStruct(TimeCurrent(), nowParts);
   nowParts.hour = 0; nowParts.min = 0; nowParts.sec = 0;
   datetime dayStart = StructToTime(nowParts);
   if(!HistorySelect(dayStart, TimeCurrent())) return "[]";
   string out = "[";
   bool first = true;
   int total = HistoryDealsTotal();
   int emitted = 0;
   for(int i = total - 1; i >= 0 && emitted < 500; i--) {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0) continue;
      long entry = HistoryDealGetInteger(ticket, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY && entry != DEAL_ENTRY_INOUT) continue;
      long type = HistoryDealGetInteger(ticket, DEAL_TYPE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue;
      datetime dealTime = (datetime)HistoryDealGetInteger(ticket, DEAL_TIME);
      string symbol = HistoryDealGetString(ticket, DEAL_SYMBOL);
      if(!first) out += ",";
      first = false;
      out += StringFormat(
         "{\"ticket\":\"%I64u\",\"positionId\":\"%I64u\",\"symbol\":\"%s\",\"type\":\"CLOSE\",\"volume\":%s,\"price\":%s,\"profit\":%s,\"commission\":%s,\"swap\":%s,\"fee\":%s,\"time\":%I64d}",
         ticket, (ulong)HistoryDealGetInteger(ticket, DEAL_POSITION_ID), JsonEscape(symbol),
         Num(HistoryDealGetDouble(ticket, DEAL_VOLUME), 4),
         Num(HistoryDealGetDouble(ticket, DEAL_PRICE), 10),
         Num(HistoryDealGetDouble(ticket, DEAL_PROFIT), 2),
         Num(HistoryDealGetDouble(ticket, DEAL_COMMISSION), 2),
         Num(HistoryDealGetDouble(ticket, DEAL_SWAP), 2),
         Num(HistoryDealGetDouble(ticket, DEAL_FEE), 2),
         (long)dealTime
      );
      emitted++;
   }
   return out + "]";
}

string RatesJson(string symbol, ENUM_TIMEFRAMES timeframe) {
   MqlRates rates[];
   ArraySetAsSeries(rates, true);
   int copied = CopyRates(symbol, timeframe, 1, MathMax(10, MathMin(BarsPerTimeframe, 100)), rates);
   if(copied <= 0) return "[]";
   string out = "[";
   for(int i = 0; i < copied; i++) {
      if(i > 0) out += ",";
      out += StringFormat(
         "{\"time\":%I64d,\"open\":%s,\"high\":%s,\"low\":%s,\"close\":%s,\"tickVolume\":%I64d}",
         (long)rates[i].time,
         Num(rates[i].open, 10), Num(rates[i].high, 10),
         Num(rates[i].low, 10), Num(rates[i].close, 10),
         (long)rates[i].tick_volume
      );
   }
   return out + "]";
}

string BuildOneMarketSymbol(string symbol) {
   if(!SymbolSelect(symbol, true)) {
      Print("VoidTrades: symbol unavailable in Market Watch: ", symbol);
      return "";
   }
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick)) return "";

   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double point = SymbolInfoDouble(symbol, SYMBOL_POINT);
   double tickSize = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE);
   double tickValue = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE);
   double contractSize = SymbolInfoDouble(symbol, SYMBOL_TRADE_CONTRACT_SIZE);
   double volumeMin = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double volumeMax = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double volumeStep = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   long stopsLevel = SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL);
   long freezeLevel = SymbolInfoInteger(symbol, SYMBOL_TRADE_FREEZE_LEVEL);

   string rates = "{\"M5\":" + RatesJson(symbol, PERIOD_M5)
      + ",\"M15\":" + RatesJson(symbol, PERIOD_M15)
      + ",\"H1\":" + RatesJson(symbol, PERIOD_H1)
      + ",\"H4\":" + RatesJson(symbol, PERIOD_H4) + "}";

   return StringFormat(
      "{\"symbol\":\"%s\",\"time\":%I64d,\"bid\":%s,\"ask\":%s,\"spreadPoints\":%s,\"digits\":%d,\"point\":%s,\"tickSize\":%s,\"tickValue\":%s,\"contractSize\":%s,\"volumeMin\":%s,\"volumeMax\":%s,\"volumeStep\":%s,\"stopsLevel\":%I64d,\"freezeLevel\":%I64d,\"rates\":%s}",
      JsonEscape(symbol), (long)tick.time,
      Num(tick.bid, digits), Num(tick.ask, digits),
      Num(point > 0 ? (tick.ask - tick.bid) / point : 0, 2), digits,
      Num(point, 10), Num(tickSize, 10), Num(tickValue, 10), Num(contractSize, 4),
      Num(volumeMin, 4), Num(volumeMax, 4), Num(volumeStep, 4),
      stopsLevel, freezeLevel, rates
   );
}

string BuildMarketData() {
   string symbols[];
   int count = StringSplit(SymbolsCSV, ',', symbols);
   if(count <= 0) return "[]";
   string out = "[";
   bool first = true;
   for(int i = 0; i < count && i < 8; i++) {
      string symbol = symbols[i];
      StringTrimLeft(symbol);
      StringTrimRight(symbol);
      if(symbol == "") continue;
      string item = BuildOneMarketSymbol(symbol);
      if(item == "") continue;
      if(!first) out += ",";
      first = false;
      out += item;
   }
   return out + "]";
}

datetime BrokerDayStart() {
   MqlDateTime parts;
   TimeToStruct(TimeCurrent(), parts);
   parts.hour = 0; parts.min = 0; parts.sec = 0;
   return StructToTime(parts);
}

void SendSnapshot() {
   if(IngestToken == "" || IngestToken == "PASTE_TOKEN_HERE") {
      Print("VoidTrades: set IngestToken in EA inputs first.");
      return;
   }
   if(DemoOnly && AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO) {
      Print("VoidTrades: blocked — this connector is demo-only.");
      return;
   }

   string company = AccountInfoString(ACCOUNT_COMPANY);
   string server = AccountInfoString(ACCOUNT_SERVER);
   string companyLower = company;
   string serverLower = server;
   StringToLower(companyLower);
   StringToLower(serverLower);
   if(StringFind(companyLower, "headway") < 0 && StringFind(serverLower, "headway") < 0) {
      Print("VoidTrades: blocked — connected account does not identify as Headway.");
      return;
   }

   string marketData = BuildMarketData();
   string payload = StringFormat(
      "{\"broker\":\"%s\",\"server\":\"%s\",\"accountLogin\":\"%I64d\",\"environment\":\"demo\",\"currency\":\"%s\",\"leverage\":%d,\"balance\":%s,\"equity\":%s,\"margin\":%s,\"freeMargin\":%s,\"marginLevel\":%s,\"positions\":%s,\"closedDeals\":%s,\"brokerDayStart\":%I64d,\"marketData\":%s}",
      JsonEscape(company), JsonEscape(server), AccountInfoInteger(ACCOUNT_LOGIN),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)), (int)AccountInfoInteger(ACCOUNT_LEVERAGE),
      Num(AccountInfoDouble(ACCOUNT_BALANCE), 2),
      Num(AccountInfoDouble(ACCOUNT_EQUITY), 2),
      Num(AccountInfoDouble(ACCOUNT_MARGIN), 2),
      Num(AccountInfoDouble(ACCOUNT_MARGIN_FREE), 2),
      Num(AccountInfoDouble(ACCOUNT_MARGIN_LEVEL), 2), BuildPositions(), BuildClosedDeals(), (long)BrokerDayStart(), marketData
   );

   char data[], result[];
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + IngestToken + "\r\n";
   StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, ArraySize(data) - 1);
   string responseHeaders;
   ResetLastError();
   int status = WebRequest("POST", IngestURL, headers, 15000, data, result, responseHeaders);
   if(status == 200) Print("VoidTrades: demo account + market data synced. ", CharArrayToString(result));
   else Print("VoidTrades: sync failed. HTTP=", status, " error=", GetLastError(), " ", CharArrayToString(result));
}

int OnInit() {
   if(DemoOnly && AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO) {
      Print("VoidTrades: demo-only connector will not run on a non-demo account.");
      return INIT_FAILED;
   }
   EventSetTimer(MathMax(5, UpdateEverySeconds));
   SendSnapshot();
   return INIT_SUCCEEDED;
}
void OnTimer() { SendSnapshot(); }
void OnDeinit(const int reason) { EventKillTimer(); }
