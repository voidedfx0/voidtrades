// VoidTrades Headway Demo Connector — READ ONLY
// Sends account and open-position snapshots to VoidTrades. Never places or closes trades.
#property strict
#property version   "1.00"
#property description "Read-only Headway demo account connector for VoidTrades"

input string IngestURL = "https://voidtrades.vercel.app/api/mt5/ingest";
input string IngestToken = "PASTE_TOKEN_HERE";
input int UpdateEverySeconds = 15;
input bool DemoOnly = true;

string JsonEscape(string value) {
   StringReplace(value, "\\", "\\\\");
   StringReplace(value, "\"", "\\\"");
   StringReplace(value, "\r", "");
   StringReplace(value, "\n", " ");
   return value;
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
         DoubleToString(PositionGetDouble(POSITION_VOLUME), 2),
         DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), 8),
         DoubleToString(PositionGetDouble(POSITION_PROFIT), 2),
         DoubleToString(PositionGetDouble(POSITION_SL), 8),
         DoubleToString(PositionGetDouble(POSITION_TP), 8)
      );
   }
   return out + "]";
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

   string payload = StringFormat(
      "{\"broker\":\"%s\",\"server\":\"%s\",\"accountLogin\":\"%I64d\",\"environment\":\"demo\",\"currency\":\"%s\",\"leverage\":%d,\"balance\":%s,\"equity\":%s,\"margin\":%s,\"freeMargin\":%s,\"marginLevel\":%s,\"positions\":%s}",
      JsonEscape(company), JsonEscape(server), AccountInfoInteger(ACCOUNT_LOGIN),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)), (int)AccountInfoInteger(ACCOUNT_LEVERAGE),
      DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2),
      DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2),
      DoubleToString(AccountInfoDouble(ACCOUNT_MARGIN), 2),
      DoubleToString(AccountInfoDouble(ACCOUNT_MARGIN_FREE), 2),
      DoubleToString(AccountInfoDouble(ACCOUNT_MARGIN_LEVEL), 2), BuildPositions()
   );

   char data[], result[];
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + IngestToken + "\r\n";
   StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, ArraySize(data) - 1);
   string responseHeaders;
   ResetLastError();
   int status = WebRequest("POST", IngestURL, headers, 10000, data, result, responseHeaders);
   if(status == 200) Print("VoidTrades: demo snapshot synced. ", CharArrayToString(result));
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
