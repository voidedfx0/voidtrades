"use client";

import { useEffect, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, Bell, Bot, BrainCircuit, CandlestickChart,
  ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Command, Cpu, Gauge, LayoutDashboard,
  Menu, MessageSquareText, MoreHorizontal, Play, Plus, Radio, Search, Send, Settings2,
  ShieldCheck, SlidersHorizontal, Sparkles, Target, Wallet, X, Zap
} from "lucide-react";

type Section = "Overview" | "AI Manager" | "Markets" | "Strategies" | "Portfolio" | "Trade Journal" | "Risk Centre";

const nav = [
  { label: "Overview" as Section, icon: LayoutDashboard },
  { label: "AI Manager" as Section, icon: BrainCircuit, tag: "CORE" },
  { label: "Markets" as Section, icon: CandlestickChart },
  { label: "Strategies" as Section, icon: Target },
  { label: "Portfolio" as Section, icon: Wallet },
  { label: "Trade Journal" as Section, icon: Activity },
  { label: "Risk Centre" as Section, icon: ShieldCheck },
];

const chart = [34,38,35,43,40,48,45,51,48,56,52,59,55,63,60,67,64,72,69,75,70,79,74,83,80,87,82,91,86,94,90,98,94,103,99,108,102,112,108,117,113,121,116,126,120,130,126,136,131,141,136,146,142,151,146,156,151,161,157,166,161,171,166,176,170,181,175,185,180,190,184,195,190,200];
type BrokerPosition = { ticket: string; symbol: string; type: string; volume: number; openPrice: number; profit: number; stopLoss: number; takeProfit: number };
type Mt5Account = { broker: string; account_login: string; server_name: string; environment: string; currency: string; balance: string; equity: string; margin: string; free_margin: string; margin_level: string | null; positions: BrokerPosition[]; received_at: string };
const money = (value: number | string, currency = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value) || 0);

function Sparkline({ values, positive = true }: { values: number[]; positive?: boolean }) {
  const min = Math.min(...values), max = Math.max(...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 300},${68 - ((v - min) / (max - min || 1)) * 58}`).join(" ");
  return <svg viewBox="0 0 300 72" preserveAspectRatio="none" className="sparkline" aria-hidden="true"><defs><linearGradient id="chartFade" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={positive ? "#b6f36b" : "#f28a8a"} stopOpacity=".2"/><stop offset="100%" stopColor={positive ? "#b6f36b" : "#f28a8a"} stopOpacity="0"/></linearGradient></defs><polygon points={`0,72 ${points} 300,72`} fill="url(#chartFade)"/><polyline points={points} fill="none" stroke={positive ? "#b6f36b" : "#f28a8a"} strokeWidth="2" vectorEffect="non-scaling-stroke"/></svg>;
}

function SectionPlaceholder({ section }: { section: Section }) {
  const copy: Record<Section, string> = {
    Overview: "", "AI Manager": "Give your trading manager instructions, review its analysis and control its operating mode.",
    Markets: "Monitor instruments, market structure and qualified opportunities from one workspace.",
    Strategies: "Teach the AI your rules, review what it has learned and validate strategies before deployment.",
    Portfolio: "Understand account equity, exposure, allocation and open positions.",
    "Trade Journal": "Review every decision, execution, adjustment and outcome with a complete audit trail.",
    "Risk Centre": "Set hard limits that remain in force in both approval and autonomous modes.",
  };
  return <div className="section-empty"><div className="empty-icon"><BrainCircuit size={24}/></div><span className="eyebrow">WORKSPACE MODULE</span><h2>{section}</h2><p>{copy[section]}</p><div className="coming-card"><span className="pulse-dot"/><div><b>{section} workspace</b><small>This module is not connected yet. No live trading actions are enabled.</small></div></div></div>;
}

export default function Home() {
  const [section, setSection] = useState<Section>("Overview");
  const [mode, setMode] = useState<"Approval" | "Autonomous">("Approval");
  const [command, setCommand] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  const [aiReplies, setAiReplies] = useState<string[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [period, setPeriod] = useState("1W");
  const [notice, setNotice] = useState("");
  const [account, setAccount] = useState<Mt5Account | null>(null);
  const [connectionLoading, setConnectionLoading] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const navTo = (item: Section) => { setSection(item); setMobileOpen(false); };
  const balance = account ? money(account.equity, account.currency) : "—";
  const positions = account?.positions ?? [];
  const connected = Boolean(account);

  useEffect(() => {
    let active = true;
    const sync = async () => {
      try {
        const response = await fetch("/api/mt5/account", { cache: "no-store" });
        if (response.status === 401) { if (active) window.location.href = "/login"; return; }
        if (!response.ok) throw new Error("Could not load broker account.");
        const data = await response.json();
        if (active) { setAccount(data.account); setConnectionError(""); }
      } catch (error) {
        if (active) setConnectionError(error instanceof Error ? error.message : "Connection check failed.");
      } finally { if (active) setConnectionLoading(false); }
    };
    sync();
    fetch("/api/instructions", { cache: "no-store" })
      .then(r => { if (r.status === 401) { window.location.href = "/login"; return null; } return r.ok ? r.json() : null; })
      .then(data => { if (active && data?.instructions) setMessages(data.instructions.map((item: { instruction: string }) => item.instruction).reverse()); })
      .catch(() => {});
    const timer = window.setInterval(sync, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  async function runMarketAnalysis() {
    setAnalysisLoading(true);
    setNotice("Sending the latest MT5 market data to Gemini...");
    try {
      const response = await fetch("/api/ai/propose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Analyse XAUUSD and BTCUSD across M5, M15, H1 and H4. Return the single best qualified opportunity or WAIT. Use the strongest complete SLP, SMC or ICT setup only. No forced trades." })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gemini proposal failed.");
      const p = data.proposal;
      setAiReplies((items) => [...items, [
        `Decision: ${p.action}`,
        p.symbol ? `Market: ${p.symbol}` : "",
        p.strategy ? `Framework: ${p.strategy}` : "",
        p.entry ? `Entry: ${p.entry}` : "",
        p.stopLoss ? `Structural stop: ${p.stopLoss}` : "",
        p.takeProfit ? `Target: ${p.takeProfit}` : "",
        p.rationale,
        ...(p.evidence || []).map((item: string) => `• ${item}`),
        `Risk gate: ${data.riskCheck.status}`,
        ...(data.riskCheck.reasons || []).map((item: string) => `• ${item}`),
        `Decision ID: ${p.decisionId}`
      ].filter(Boolean).join("\\n")]);
      setNotice(data.riskCheck.status === "RISK_CHECK_PASSED"
        ? "Proposal saved and passed the risk gate. Demo execution remains disabled."
        : "Decision saved. Risk gate blocked execution or AI selected WAIT. No trades were placed.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not run AI analysis.");
    } finally {
      setAnalysisLoading(false);
    }
  }

  async function submitInstruction(e: React.FormEvent) {
    e.preventDefault();
    if (!command.trim()) return;
    setNotice("Saving instruction...");
    try {
      const response = await fetch("/api/instructions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction: command.trim(), instruction_type: "standing" })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save instruction.");
      setMessages((m) => [...m, data.instruction.instruction]);
      setCommand("");
      setNotice("Instruction saved. Asking Gemini to review it...");
      try {
        const aiResponse = await fetch("/api/ai/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: data.instruction.instruction })
        });
        const aiData = await aiResponse.json();
        if (!aiResponse.ok) throw new Error(aiData.error || "Gemini analysis failed.");
        setAiReplies((items) => [...items, aiData.answer]);
        setNotice("Gemini analysis complete. Analysis only — no trades were placed.");
      } catch (aiError) {
        setNotice(aiError instanceof Error ? aiError.message : "Instruction saved, but Gemini analysis failed.");
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save instruction."); }
  }

  return (
    <main className="app-shell">
      {mobileOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand"><div className="brand-mark"><span>V</span><i/></div><div className="brand-name">void<span>trades</span><small>PERSONAL TRADING INTELLIGENCE</small></div><button className="icon-button sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={17}/></button></div>
        <div className="workspace-label">WORKSPACE <span>PERSONAL</span></div>
        <nav className="main-nav">{nav.map(({label, icon: Icon, tag}) => <button key={label} onClick={() => navTo(label)} className={`nav-item ${section === label ? "active" : ""}`}><Icon size={17}/><span>{label}</span>{tag && <em>{tag}</em>}{section === label && <i/>}</button>)}</nav>
        <div className="sidebar-bottom"><div className="connection-card"><div className="connection-top"><span className="status-ring"/><b>MT5 CONNECTION</b><span className={connected ? "buy-tag" : "offline-pill"}>{connectionLoading ? "CHECKING" : connected ? "CONNECTED" : "OFFLINE"}</span></div><p>{connected ? `${account?.broker} · ${account?.server_name} · Updated ${new Date(account!.received_at).toLocaleTimeString()}` : connectionError || "Waiting for your Headway demo account sync."}</p><button onClick={() => navTo("Portfolio")}>Configure connection <ChevronRight size={14}/></button></div><button className="nav-item settings-link" onClick={() => setNotice("Settings will be added with the account and security milestone.")}><Settings2 size={17}/><span>Settings</span></button><div className="profile"><div className="avatar">V</div><div><b>My workspace</b><small>Personal account</small></div><MoreHorizontal size={18}/></div></div>
      </aside>

      <section className="main-area">
        <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={19}/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/> <b>{section}</b></div></div><div className="topbar-actions"><div className="system-status"><span className="pulse-dot"/> SYSTEM READY <i/> {connected ? "BROKER CONNECTED" : "BROKER DISCONNECTED"}</div><button className="icon-button" aria-label="Search"><Search size={17}/></button><button className="icon-button notification" aria-label="Notifications"><Bell size={17}/><i/></button><div className="top-avatar">V</div></div></header>
        <div className="page-content">
          {section === "Overview" ? <>
            <div className="welcome-row"><div><div className="eyebrow"><span className="pulse-dot"/> YOUR PRIVATE TRADING DESK</div><h1>Good morning<span className="lime">.</span></h1><p>Your AI manager is standing by. Set the direction — it handles the work.</p></div><button className="date-button"><span className="date-dot"/> Wednesday, December 2, 2026 <ChevronDown size={14}/></button></div>
            <div className="hero-grid">
              <div className="equity-card panel"><div className="panel-head"><div><span className="eyebrow">TOTAL ACCOUNT EQUITY · {account?.broker ?? "MT5 NOT CONNECTED"}</span><div className="equity-value">{balance}<span className="currency">USD</span></div></div><div className="sample-tag">{connected ? "LIVE DEMO DATA" : "AWAITING MT5"}</div></div><div className="equity-meta"><span className="muted">Balance {account ? money(account.balance, account.currency) : "—"}</span><span className="meta-sep"/> <span className="muted">{account?.environment ?? "No broker data"}</span></div><div className="chart-wrap"><div className="chart-y"><span>25.0k</span><span>24.5k</span><span>24.0k</span><span>23.5k</span></div><div className="chart-main"><div className="chart-grid"><i/><i/><i/><i/></div><svg viewBox="0 0 760 190" preserveAspectRatio="none" className="equity-chart"><defs><linearGradient id="equityFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#b6f36b" stopOpacity=".2"/><stop offset="100%" stopColor="#b6f36b" stopOpacity="0"/></linearGradient></defs><polygon points={`0,190 ${chart.map((v,i)=>`${(i/(chart.length-1))*760},${180-(v-34)*1.48}`).join(" ")} 760,190`} fill="url(#equityFill)"/><polyline points={chart.map((v,i)=>`${(i/(chart.length-1))*760},${180-(v-34)*1.48}`).join(" ")} fill="none" stroke="#b6f36b" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/></svg></div></div><div className="chart-footer"><div>{["1D","1W","1M","3M","1Y","ALL"].map(p=><button key={p} onClick={()=>setPeriod(p)} className={period===p?"selected":""}>{p}</button>)}</div><span>ILLUSTRATIVE PERFORMANCE</span></div></div>
              <div className="manager-card panel"><div className="manager-top"><div className="ai-orb"><div/><BrainCircuit size={23}/></div><span className="live-label"><i/> STANDING BY</span></div><span className="eyebrow">YOUR AI TRADING MANAGER</span><h2>Markets move.<br/><span>You stay in control.</span></h2><p>Give instructions in plain language. Your AI analyses, plans and manages trades within your rules.</p><div className="mode-label">OPERATING MODE</div><div className="mode-switch"><button onClick={()=>setMode("Approval")} className={mode==="Approval"?"chosen":""}><ShieldCheck size={14}/> Approval</button><button onClick={()=>setMode("Autonomous")} className={mode==="Autonomous"?"chosen":""}><Zap size={14}/> Autonomous</button></div><div className="mode-note">{mode==="Approval"?"Every new order waits for your confirmation.":"Autonomous mode selected — live execution remains disabled until the broker bridge and safeguards are verified."}</div><button className="primary-button" onClick={()=>navTo("AI Manager")}>Open AI command centre <ArrowUpRight size={16}/></button></div>
            </div>
            <div className="metric-grid"><div className="metric-card panel"><div className="metric-label">BALANCE <Wallet size={16}/></div><strong>{account ? money(account.balance, account.currency) : "—"}</strong><small>{account ? "Headway demo account" : "Waiting for MT5"}</small></div><div className="metric-card panel"><div className="metric-label">OPEN POSITIONS <CandlestickChart size={16}/></div><strong>{String(positions.length).padStart(2,"0")}</strong><small>{connected ? "Actual MT5 positions" : "No broker data"}</small></div><div className="metric-card panel"><div className="metric-label">FLOATING P&amp;L <ArrowUpRight size={16}/></div><strong className={positions.reduce((sum,p)=>sum+p.profit,0)>=0?"positive":"negative"}>{account ? money(positions.reduce((sum,p)=>sum+p.profit,0),account.currency) : "—"}</strong><small>Open positions only</small></div><div className="metric-card panel"><div className="metric-label">FREE MARGIN <Gauge size={16}/></div><strong>{account ? money(account.free_margin,account.currency) : "—"}</strong><small>{account?.margin_level ? `Margin level ${Number(account.margin_level).toFixed(1)}%` : "From MT5 account"}</small></div></div>
            <div className="lower-grid"><div className="panel positions-panel"><div className="section-heading"><div><span className="eyebrow">LIVE WORKSPACE PREVIEW</span><h3>Open positions <span className="count">{String(positions.length).padStart(2,"0")}</span></h3></div><button className="text-button" onClick={()=>navTo("Portfolio")}>View portfolio <ArrowUpRight size={14}/></button></div><div className="table-wrap"><table><thead><tr><th>INSTRUMENT</th><th>TYPE / SIZE</th><th>ENTRY</th><th>MARKET</th><th>UNREALIZED P&amp;L</th></tr></thead><tbody>{positions.map(p=><tr key={p.ticket}><td><b>{p.symbol}</b><small>Ticket #{p.ticket}</small></td><td><span className={p.type.toLowerCase().includes("buy")?"buy-tag":"sell-tag"}>{p.type}</span><small>{p.volume} lot</small></td><td>{p.openPrice}</td><td>—</td><td className={p.profit>=0?"positive":"negative"}>{money(p.profit,account?.currency ?? "USD")}</td></tr>)}</tbody></table></div><div className="table-disclaimer">{connected ? "Live read-only Headway MT5 demo snapshot · Auto-refreshes every 15 seconds" : "No broker snapshot received yet. Keep MT5 and the VoidTrades EA running."}</div></div>
              <div className="panel activity-panel"><div className="section-heading"><div><span className="eyebrow">SYSTEM FEED</span><h3>Manager activity</h3></div><button className="icon-button small-icon" aria-label="More activity"><MoreHorizontal size={17}/></button></div><div className="activity-list"><div className="activity-item"><div className="activity-icon green"><Radio size={15}/></div><div><b>Market monitor initialized</b><small>{connected ? `Connected to ${account?.server_name}` : "Waiting for MT5 connection"}</small></div><time>Now</time></div><div className="activity-item"><div className="activity-icon purple"><BrainCircuit size={15}/></div><div><b>Strategy profile pending</b><small>Teach the AI your trading rules</small></div><time>—</time></div><div className="activity-item"><div className="activity-icon amber"><ShieldCheck size={15}/></div><div><b>Risk controls not configured</b><small>Set limits before enabling execution</small></div><time>—</time></div></div><button className="activity-link" onClick={()=>navTo("AI Manager")}>Go to AI manager <ArrowUpRight size={14}/></button></div></div>
          </> : section === "AI Manager" ? <div className="ai-page"><div className="welcome-row"><div><div className="eyebrow"><span className="pulse-dot"/> YOUR TRADING COPILOT</div><h1>AI command centre<span className="lime">.</span></h1><p>Set objectives and standing instructions. The manager will work within your approved risk policy.</p></div><span className="sample-tag">NOT CONNECTED</span></div><div className="ai-layout"><div className="panel chat-panel"><div className="chat-head"><div className="ai-orb small-orb"><BrainCircuit size={20}/></div><div><b>Void AI</b><small>Strategy intelligence · Offline execution</small></div><span className={connected ? "buy-tag" : "offline-pill"}>{connected ? "DEMO LINKED" : "NO BROKER"}</span></div><button className="primary-button" type="button" onClick={runMarketAnalysis} disabled={analysisLoading}><Sparkles size={15}/>{analysisLoading ? "Analysing markets..." : "Run AI market analysis"}<ArrowUpRight size={15}/></button><div className="chat-body"><div className="assistant-message"><div className="message-avatar"><Bot size={16}/></div><div><b>Void AI</b><p>I'm ready to learn your trading approach. Start by telling me your objectives, preferred markets, strategy rules or risk limits.</p><small>Ask Void AI to analyse connected market data, or save a standing instruction below.</small></div></div>{messages.map((m,i)=><div className="user-message" key={i}>{m}</div>)}{aiReplies.map((reply,i)=><div className="assistant-message" key={`ai-${i}`}><div className="message-avatar"><Bot size={16}/></div><div><b>Void AI · Gemini</b><p style={{whiteSpace:"pre-wrap"}}>{reply}</p><small>Analysis only · No trade execution</small></div></div>)}</div><form className="command-form" onSubmit={submitInstruction}><textarea value={command} onChange={e=>setCommand(e.target.value)} placeholder="Give your trading manager an instruction..." rows={2}/><div><span><Command size={13}/> Instructions save to your account</span><button type="submit" disabled={!command.trim()}><Send size={15}/> Send instruction</button></div></form>{notice && <div className="inline-notice">{notice}</div>}</div><div className="ai-side"><div className="panel side-panel"><span className="eyebrow">OPERATING PERMISSIONS</span><h3>Execution mode</h3><div className="mode-switch vertical"><button onClick={()=>setMode("Approval")} className={mode==="Approval"?"chosen":""}><ShieldCheck size={14}/> Approval required</button><button onClick={()=>setMode("Autonomous")} className={mode==="Autonomous"?"chosen":""}><Zap size={14}/> Autonomous</button></div><p>Live order execution is locked until MT5 connectivity, strategy validation and risk safeguards are configured.</p></div><div className="panel side-panel"><span className="eyebrow">QUICK INSTRUCTIONS</span>{["Only trade my approved strategy","Avoid high-impact news events","Manage my existing AI positions","Pause new entries for today"].map(t=><button className="quick-prompt" key={t} onClick={()=>setCommand(t)}><Plus size={14}/>{t}</button>)}</div></div></div></div> : <SectionPlaceholder section={section}/>}
        </div>
        <footer className="footer"><span>VOIDTRADES <i/> PERSONAL AI TRADING SYSTEM</span><span><CircleHelp size={13}/> Built for disciplined execution</span></footer>
      </section>
    </main>
  );
}