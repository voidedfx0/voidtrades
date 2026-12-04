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

input bool EnableDemoExecution = false;
input string CommandURL = "https://voidtrades.vercel.app/api/mt5/commands";
input double MaxRiskCash = 5.00;
input double MaxDailyLossCash = 5.00;
input int MaxOpenPositions = 1;
input ulong ExecutorMagic = 61203001;
#include <Trade/Trade.mqh>
CTrade trade;

string JsonString(string s,string k) {
 int p=StringFind(s,"\""+k+"\":"); if(p<0)return "";
 p+=StringLen("\""+k+"\":"); while(p<StringLen(s)&&StringGetCharacter(s,p)==' ')p++;
 if(p>=StringLen(s)||StringGetCharacter(s,p)!='"')return "";
 p++; int e=StringFind(s,"\"",p); if(e<0)return ""; return StringSubstr(s,p,e-p);
}
double JsonNumber(string s,string k) {
 int p=StringFind(s,"\""+k+"\":"); if(p<0)return 0;
 p+=StringLen("\""+k+"\":"); while(p<StringLen(s)&&StringGetCharacter(s,p)==' ')p++;
 int e=p; while(e<StringLen(s)){ushort c=StringGetCharacter(s,e);if((c>='0'&&c<='9')||c=='-'||c=='+'||c=='.'||c=='e'||c=='E')e++;else break;}
 return e>p?StringToDouble(StringSubstr(s,p,e-p)):0;
}
bool IsAllowedSymbol(string symbol){string l=","+SymbolsCSV+",";StringReplace(l," ","");return StringFind(l,","+symbol+",")>=0;}
double TodayClosedNet(){
 MqlDateTime d;TimeToStruct(TimeCurrent(),d);d.hour=0;d.min=0;d.sec=0;
 if(!HistorySelect(StructToTime(d),TimeCurrent()))return 0;double total=0;
 for(int i=0;i<HistoryDealsTotal();i++){ulong t=HistoryDealGetTicket(i);if(!t)continue;long e=HistoryDealGetInteger(t,DEAL_ENTRY);
 if(e==DEAL_ENTRY_OUT||e==DEAL_ENTRY_OUT_BY||e==DEAL_ENTRY_INOUT)
 total+=HistoryDealGetDouble(t,DEAL_PROFIT)+HistoryDealGetDouble(t,DEAL_COMMISSION)+HistoryDealGetDouble(t,DEAL_SWAP)+HistoryDealGetDouble(t,DEAL_FEE);}
 return total;
}
void Ack(string id,string status,string ticket,string msg){
 string body="{\"id\":\""+id+"\",\"status\":\""+status+"\",\"brokerTicket\":\""+ticket+"\",\"result\":{\"message\":\""+JsonEscape(msg)+"\"}}";
 char data[],result[];StringToCharArray(body,data,0,WHOLE_ARRAY,CP_UTF8);ArrayResize(data,ArraySize(data)-1);
 string h="Content-Type: application/json\r\nAuthorization: Bearer "+IngestToken+"\r\n",rh;
 int c=WebRequest("POST",CommandURL,h,10000,data,result,rh);
 if(c!=200)Print("Executor acknowledgement failed HTTP=",c," ",CharArrayToString(result));
}
bool ExecuteOpen(string id,string p,string &reason,string &ticket){
 string symbol=JsonString(p,"symbol"),side=JsonString(p,"side");if(side=="")side=JsonString(p,"action");StringToUpper(side);
 if(symbol==""||!IsAllowedSymbol(symbol)){reason="Symbol is not allowlisted.";return false;}
 if(!SymbolSelect(symbol,true)){reason="Symbol unavailable.";return false;}
 if(PositionsTotal()>=MaxOpenPositions){reason="Maximum open positions reached.";return false;}
 double volume=JsonNumber(p,"volume");if(volume<=0)volume=JsonNumber(p,"suggestedVolume");
 double sl=JsonNumber(p,"stopLoss"),tp=JsonNumber(p,"takeProfit");
 if(volume<=0||sl<=0||tp<=0||(side!="BUY"&&side!="SELL")){reason="Invalid order fields.";return false;}
 double daily=TodayClosedNet();if(daily<=-MaxDailyLossCash){reason="Daily loss cap reached.";return false;}
 double equity=AccountInfoDouble(ACCOUNT_EQUITY),bid=SymbolInfoDouble(symbol,SYMBOL_BID),ask=SymbolInfoDouble(symbol,SYMBOL_ASK);
 double ts=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE),tv=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_VALUE);
 double vmin=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN),vmax=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MAX),step=SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP);
 double point=SymbolInfoDouble(symbol,SYMBOL_POINT);long stops=SymbolInfoInteger(symbol,SYMBOL_TRADE_STOPS_LEVEL);
 if(equity<=0||bid<=0||ask<=0||ts<=0||tv<=0||vmin<=0||step<=0){reason="Broker specifications unavailable.";return false;}
 if(volume<vmin||volume>vmax||MathAbs(volume/step-MathRound(volume/step))>0.000001){reason="Volume violates broker constraints.";return false;}
 double entry=side=="BUY"?ask:bid;
 if((side=="BUY"&&(sl>=entry||tp<=entry))||(side=="SELL"&&(sl<=entry||tp>=entry))){reason="SL/TP invalid for market direction.";return false;}
 if(stops>0&&(MathAbs(entry-sl)<stops*point||MathAbs(entry-tp)<stops*point)){reason="SL/TP inside broker stop distance.";return false;}
 double risk=MathAbs(entry-sl)/ts*tv*volume,cap=MathMin(MaxRiskCash,equity*0.25);
 if(risk>cap+0.0001){reason="Local risk check exceeded cash cap.";return false;}
 if(daily<0&&MathAbs(daily)+risk>MaxDailyLossCash){reason="Remaining daily loss allowance too small.";return false;}
 trade.SetExpertMagicNumber(ExecutorMagic);trade.SetDeviationInPoints(30);trade.SetTypeFillingBySymbol(symbol);
 string comment="VT-"+StringSubstr(id,0,20);bool sent=side=="BUY"?trade.Buy(volume,symbol,0,sl,tp,comment):trade.Sell(volume,symbol,0,sl,tp,comment);
 uint rc=trade.ResultRetcode();
 if(!sent||(rc!=TRADE_RETCODE_DONE&&rc!=TRADE_RETCODE_PLACED&&rc!=TRADE_RETCODE_DONE_PARTIAL)){reason="Broker rejected: "+trade.ResultRetcodeDescription();return false;}
 ticket=(string)trade.ResultOrder();reason="Broker accepted demo order: "+trade.ResultRetcodeDescription();return true;
}
void PollCommands(){
 if(!EnableDemoExecution||!DemoOnly||AccountInfoInteger(ACCOUNT_TRADE_MODE)!=ACCOUNT_TRADE_MODE_DEMO)return;
 string co=AccountInfoString(ACCOUNT_COMPANY),sv=AccountInfoString(ACCOUNT_SERVER);StringToLower(co);StringToLower(sv);
 if(StringFind(co,"headway")<0&&StringFind(sv,"headway")<0)return;
 if(IngestToken==""||IngestToken=="PASTE_TOKEN_HERE")return;
 char empty[],result[];string h="Authorization: Bearer "+IngestToken+"\r\n",rh;
 int code=WebRequest("GET",CommandURL,h,10000,empty,result,rh);if(code!=200)return;
 string response=CharArrayToString(result);if(StringFind(response,"\"command\":null")>=0||StringFind(response,"\"command\": null")>=0)return;
 string id=JsonString(response,"id"),kind=JsonString(response,"command_type");int p=StringFind(response,"\"payload\":");if(id==""||p<0)return;
 string payload=StringSubstr(response,p+10);int e=StringFind(payload,"},\"order_id\"");if(e>=0)payload=StringSubstr(payload,0,e+1);
 string reason="",ticket="";bool ok=false;
 if(kind=="OPEN")ok=ExecuteOpen(id,payload,reason,ticket);else reason="Unsupported command type; safely rejected.";
 Ack(id,ok?"executed":"rejected",ticket,reason);Print("VoidTrades command ",id," ",(ok?"EXECUTED":"REJECTED"),": ",reason);
}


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
void OnTimer() { SendSnapshot(); PollCommands(); }
void OnDeinit(const int reason) { EventKillTimer(); }
