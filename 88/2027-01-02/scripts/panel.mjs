// Sign-off demo only: one page of buttons that set up each visitor and each fault.
import http from "node:http";
import { Browser, qa, newUser, event, L3, L2 } from "./lib.mjs";
const PHRASE = process.env.PHRASE, LAST = process.env.LAST, W = "http://localhost:8092", PR = "http://localhost:8090", MAIN = "http://localhost:8091";
let now = { who: "Signed out", user: null, plans: "none", ends: null }, services = "working";
const send = async (u, t) => { const r = await event(u.id, t); if (r.status !== 200) throw Error("event " + r.status); };
const signIn = async () => { const user = await newUser(), o = W;
  const r = await fetch(o + "/auth/sign-in", { method: "POST", redirect: "manual", headers: { origin: o, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ email: user.email, password: "correct horse battery" }) });
  const cookies = r.headers.getSetCookie(); if (r.status !== 303 || !cookies.some((c) => c.startsWith("jj_at="))) throw Error("sign-in " + r.status); return { user, cookies }; };
const need = () => { if (!now.user) throw Error("Choose a buyer first."); return now.user; };
const acts = {
  out: async (req) => { const r = await fetch(W + "/auth/sign-out", { method: "POST", redirect: "manual", headers: { origin: W, cookie: req.headers.cookie ?? "", "content-type": "application/x-www-form-urlencoded" }, body: "next=/" });
    now = { who: "Signed out", user: null, plans: "none", ends: null }; return r.headers.getSetCookie(); },
  none: async () => { const { user, cookies } = await signIn(); now = { who: "Signed in", user, plans: "nothing bought", ends: null }; return cookies; },
  lifetime: async () => { const { user, cookies } = await signIn(); await qa("buy", { id: user.id, plan: "COURSE" }); await send(user, "INITIAL_PURCHASE"); now = { who: "Signed in", user, kind: "lifetime", plans: "Lifetime purchase", ends: null }; return cookies; },
  monthly: async () => { const { user, cookies } = await signIn(); await qa("buy", { id: user.id, plan: "SUBSCRIPTION", days: 30 }); await send(user, "INITIAL_PURCHASE"); now = { who: "Signed in", user, kind: "monthly", plans: "active Monthly subscription", ends: null }; return cookies; },
  refund: async () => { const u = need();
    if (now.kind === "lifetime") await qa("refundOneTime", { id: u.id }); else if (now.kind === "monthly") await qa("sub", { id: u.id, set: { refunded_at: new Date().toISOString() } }); else throw Error("This account has nothing to refund.");
    await send(u, "CANCELLATION"); now = { ...now, kind: null, plans: now.plans.replace("active ", "") + ", refunded", ends: null }; },
  cancelled: async () => { const { user, cookies } = await signIn(); await qa("buy", { id: user.id, plan: "SUBSCRIPTION", days: 90 / 86400 }); await qa("sub", { id: user.id, set: { unsubscribe_detected_at: new Date().toISOString() } }); await send(user, "CANCELLATION");
    now = { who: "Signed in", user, kind: "cancelled", plans: "Monthly, cancelled", ends: Date.now() + 90_000 }; return cookies; },
  working: async () => { await qa("faults", []); services = "working"; },
  fails: async () => { await qa("faults", [{ match: "/rest/v1/entitlements", kind: "500" }]); services = "the purchase lookup fails"; },
  silent: async () => { await qa("faults", [{ match: "/rest/v1/entitlements", kind: "hang" }]); services = "the purchase lookup never answers"; },
};
const b = (a, t) => `<form method="post" action="/do/${a}"><button>${t}</button></form>`;
const open = `<a class="go" href="${W}${L3}" target="_blank">Open the paid lesson</a>`;
const site = (base) => [["Lesson 1", process.env.FIRST], ["Lesson 2", L2], ["Lesson 3", L3], ["Last lesson", LAST]].map(([t, p]) => `<a href="${base}${p}" target="_blank">${t}</a>`).join(" ");
const page = (error) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sign-off demo: jazzjamweb#88</title>
<style>body{font:16px/1.5 system-ui;max-width:46rem;margin:0 auto;padding:1rem 1rem 4rem;color:#1d2430;background:#fff}#state{position:sticky;top:0;background:#e8f0fe;border:1px solid #9db7e8;padding:.6rem 1rem;border-radius:8px}h2{margin:2rem 0 .3rem;font-size:1.15rem}form{display:inline-block;margin:.25rem .4rem .25rem 0}button,a.go{font:inherit;padding:.5rem .9rem;border-radius:6px;border:1px solid #1d4ed8;background:#fff;color:#1d4ed8;cursor:pointer;text-decoration:none;display:inline-block}a.go{background:#1d4ed8;color:#fff}code{background:#eef;padding:.1rem .3rem}.err{color:#b00020}.site a{margin-right:1rem}</style>
<h1>Sign-off demo: jazzjamweb#88</h1><p>Local only. Lesson 3 is set as paid here; purchases and the teaser's “buy” and “try again” wording are stand-ins.</p>
<div id="state"><b>Visitor:</b> ${now.who}, ${now.plans}<span id="left"></span><br><b>Services:</b> ${services}</div>${error ? `<p class="err">${error}</p>` : ""}
<h2>1. Both plans open the lessons</h2>${b("lifetime", "Be a Lifetime buyer")}${b("monthly", "Be a Monthly subscriber")}<br>${open}
<h2>2. Everyone else is held back</h2>${b("out", "Be signed out")}${b("none", "Be signed in, nothing bought")}<br>${open}<p>In the lesson, press Ctrl+U for the page source, then Ctrl+F and search for: <code>${PHRASE}</code></p>
<h2>3. Access ends when the purchase does</h2>${b("lifetime", "Be a Lifetime buyer")}${b("monthly", "Be a Monthly subscriber")}${b("refund", "Refund this account")}<br>${b("cancelled", "Be a cancelled Monthly with 90 seconds of paid time left")}<br>${open}
<h2>4. A buyer isn't locked out by a glitch</h2>${b("lifetime", "Be a Lifetime buyer")}<br>${b("fails", "Purchase lookup fails")}${b("silent", "Purchase lookup never answers")}${b("working", "Services working again")}<br>${open}
<h2>5. Nothing changes on the live site</h2><p>Real lessons, no demo changes.</p>${b("out", "Be signed out")}${b("none", "Be signed in, nothing bought")}<div class="site"><p><b>This PR:</b> ${site(PR)}</p><p><b>Today's site (main):</b> ${site(MAIN)}</p></div>
<script>const e=${now.ends};const f=()=>{const s=Math.ceil((e-Date.now())/1000);document.getElementById("left").textContent=s>0?", "+s+" seconds of paid time left":", paid time is over"};if(e){f();setInterval(f,500)}</script></html>`;
http.createServer(async (req, res) => { const html = (s, t) => { res.writeHead(s, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(t); };
  try { if (req.method === "POST" && req.url.startsWith("/do/")) { const act = acts[req.url.slice(4)]; if (!act) return html(404, page("No such button")); const cookies = (await act(req)) ?? []; res.writeHead(303, { location: "/", "set-cookie": cookies }); return res.end(); }
    html(200, page()); } catch (e) { html(500, page(e.message)); } }).listen(8095, "127.0.0.1", () => console.log("panel up"));
