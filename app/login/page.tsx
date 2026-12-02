"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BrainCircuit, LoaderCircle, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const supabase = createClient();
      if (isSignUp) {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (authError) throw authError;
        if (!data.session) {
          setMessage("Account created. Check your email to confirm your address, then sign in.");
        } else {
          router.replace("/");
          router.refresh();
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        const next = searchParams.get("next");
        router.replace(next && next.startsWith("/") ? next : "/");
        router.refresh();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <div className="login-glow" />
      <section className="login-card">
        <div className="login-brand">
          <div className="login-mark"><span>V</span><i /></div>
          <div>void<span>trades</span><small>PERSONAL TRADING INTELLIGENCE</small></div>
        </div>
        <div className="login-orb"><BrainCircuit size={25} /></div>
        <span className="eyebrow">YOUR PRIVATE TRADING DESK</span>
        <h1>{isSignUp ? "Create your account." : "Welcome back."}</h1>
        <p className="login-copy">Your AI trading manager, strategy library and risk controls in one secure workspace.</p>
        <form className="login-form" onSubmit={handleSubmit}>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete={isSignUp ? "new-password" : "current-password"} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" />
          {error && <div className="login-error" role="alert">{error}</div>}
          {message && <div className="login-message" role="status">{message}</div>}
          <button className="login-submit" type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={17} className="spin" /> : <>{isSignUp ? "Create account" : "Sign in"} <ArrowRight size={16} /></>}
          </button>
        </form>
        <button className="login-toggle" onClick={() => { setIsSignUp((value) => !value); setError(""); setMessage(""); }}>
          {isSignUp ? "Already have an account? Sign in" : "New to VoidTrades? Create an account"}
        </button>
        <div className="login-security"><ShieldCheck size={14} /> Protected by Supabase authentication</div>
      </section>
    </main>
  );
}
