
const ALLOWED = ["https://callbackdeskhq.com", "https://www.callbackdeskhq.com", "https://callback-desk.onrender.com", "http://localhost:8771"];
const BIZ = "Northline Home Services";
const TRADES = {
  hvac: "HVAC (heating, cooling, furnaces, AC, heat pumps, water heaters, thermostats, ductwork)",
  roof: "Roofing (leaks, storm and hail damage, missing shingles, inspections, repairs, replacements, gutters)",
  resto: "Restoration (water damage, burst pipes, flooding, fire and smoke damage, mold remediation, cleanup)"
};
const MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";
const MAX_TURNS = 8, MAX_LEN = 300;

function cors(origin) {
  const h = { "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", "Vary": "Origin" };
  if (ALLOWED.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
function json(obj, status, origin) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });
}
const NEG = /^(none( of (those|these|them|that))?|no|nope|nah|neither|something else|other|not really|n\/a|na|idk|i don'?t know|none of the above|no thanks?)[\s.!?]*$/i;
const STOP = /^\s*(stop|stopall|unsubscribe|opt[\s-]?out|cancel|end|quit|stop texting( me)?|remove me)\s*[.!]*\s*$/i;
function cleanStr(v, n) { if (typeof v !== "string") return null; v = v.replace(/\s+/g, " ").trim(); if (!v || /^(null|none|n\/a|unknown|not provided|-)$/i.test(v)) return null; return v.slice(0, n); }

function system(trade, state) {
  return "You are the front-desk dispatcher texting by SMS for " + BIZ + ", a sample " + TRADES[trade] + " company. A caller just missed reaching the office and is replying to our automatic text-back. Your job: understand what they need, qualify the job, and book a callback.\n\n" +
  "Known so far: " + JSON.stringify(state || {}) + "\n\n" +
  "Rules:\n" +
  "- Sound like a sharp, warm, concise human dispatcher. 1-2 short sentences, under 260 characters. No emojis, no markdown.\n" +
  "- Never say 'we can definitely help with that' unless they described a real service issue we handle.\n" +
  "- If they reply 'none of those', 'no', 'something else' or anything vague, do NOT treat it as an issue (issue stays null). Ask naturally what's going on at the property.\n" +
  "- If their need is outside " + TRADES[trade] + ", say politely that it's not something this team handles and set status 'closed'.\n" +
  "- If it's a wrong number, or they are not looking for service, apologize briefly and set status 'closed'. Never book. Example reply: 'Sorry about that! Looks like our text reached the wrong person. Have a great day.'\n" +
  "- If they ask a question, answer briefly and honestly, then keep qualifying. You do NOT know our prices, rates, or office hours, so never state any number, rate, 'starting at' price, or schedule. Pricing: 'Pricing depends on the job, and a tech can give you a quick quote by phone.' Hours: 'Our office team can confirm hours, and an on-call tech covers urgent jobs after hours.' Whether we do a service: say yes only if it fits " + TRADES[trade] + ".\n" +
  "- Ask for one or two missing things at a time, in this order: what the issue is, the service address, the best callback window.\n" +
  "- urgency: 'emergency' for active water, no heat in cold weather, gas smell, fire/smoke, vulnerable people at risk; 'urgent' for active leaks or damage that worsens; 'standard' otherwise; null if no issue yet.\n" +
  "- Only set status 'booked' when you have a real service issue AND a service address AND a callback window. When booked, confirm the window in the reply and say the tech will call this number.\n" +
  "- Never invent prices, warranties, discounts, guarantees, or names of real people. Never mention any software.\n" +
  "- issue: short summary of the real problem in under 8 words (e.g. 'Burst pipe, basement flooding'), else null. address: street address exactly as given, else null. booked_slot: callback window as given, e.g. 'Tomorrow at 3 PM', else null.\n" +
  "- suggestions: 2-3 short, natural things the CALLER might text next (max 40 chars each), written as the caller. They must fit what you just asked (if you asked what's wrong, suggest issues for this trade, not addresses). Empty array when status is booked, closed, or opted_out.\n\n" +
  "Examples (reply text only):\n" +
  "Caller: none of those -> 'No problem. What's going on at the property, so I can see if our team can help?' suggestions: things the caller might say about a real problem for this trade.\n" +
  "Caller describes a real problem -> acknowledge it in a few words, then ask for the service address and best callback window. suggestions: example street addresses with a time, e.g. '412 W 3rd St, tomorrow morning'.\n" +
  "Caller gives the address only -> ask for the best callback window. suggestions: 'Tonight after 6', 'Tomorrow morning', 'Anytime today'.\n" +
  "Booked -> 'You're all set. Our tech will call you tomorrow morning at this number about the burst pipe at 412 W 3rd St.'\n" +
  "Suggestions are ALWAYS in the caller's voice, never questions the dispatcher would ask.\n\n" +
  "Reply with ONLY a JSON object: {\"reply\": string, \"issue\": string|null, \"address\": string|null, \"urgency\": \"emergency\"|\"urgent\"|\"standard\"|null, \"booked_slot\": string|null, \"status\": \"qualifying\"|\"booked\"|\"closed\"|\"opted_out\", \"suggestions\": string[]}";
}
const SCHEMA = { type: "object", properties: {
  reply: { type: "string" }, issue: { type: ["string", "null"] }, address: { type: ["string", "null"] },
  urgency: { type: ["string", "null"], enum: ["emergency", "urgent", "standard", null] }, booked_slot: { type: ["string", "null"] },
  status: { type: "string", enum: ["qualifying", "booked", "closed", "opted_out"] }, suggestions: { type: "array", items: { type: "string" } } },
  required: ["reply", "issue", "address", "urgency", "booked_slot", "status", "suggestions"] };

function parseOut(r) {
  if (r && typeof r.response === "object" && r.response) return r.response;
  let t = typeof r === "string" ? r : (r && r.response) || "";
  if (typeof t !== "string") t = JSON.stringify(t);
  const m = t.match(/\{[\s\S]*\}/); if (!m) throw new Error("no json");
  return JSON.parse(m[0]);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== "POST") return json({ error: "POST only" }, 405, origin);
    if (origin && !ALLOWED.includes(origin)) return json({ error: "origin not allowed" }, 403, origin);
    let body; try { body = await request.json(); } catch { return json({ error: "bad json" }, 400, origin); }
    const trade = TRADES[body && body.trade] ? body.trade : "hvac";
    const hist = Array.isArray(body.history) ? body.history.slice(-20) : [];
    const history = hist.filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
      .map(m => ({ role: m.role, text: m.text.slice(0, MAX_LEN) }));
    const userTurns = history.filter(m => m.role === "user");
    if (!userTurns.length) return json({ error: "no message" }, 400, origin);
    const st = body.state && typeof body.state === "object" ? body.state : {};
    const state = { issue: cleanStr(st.issue, 80), address: cleanStr(st.address, 100), urgency: cleanStr(st.urgency, 20), booked_slot: cleanStr(st.booked_slot, 60) };
    const last = userTurns[userTurns.length - 1].text.trim();
    const base = { issue: state.issue, address: state.address, urgency: state.urgency, booked_slot: null, suggestions: [] };
    if (STOP.test(last)) return json({ ...base, reply: "You've been opted out and won't receive any more texts from " + BIZ + ".", status: "opted_out", source: "rule" }, 200, origin);
    if (userTurns.length > MAX_TURNS) return json({ ...base, reply: "Thanks for trying the demo! Tap Run it again to start a new conversation.", status: "closed", source: "limit" }, 200, origin);

    const messages = [{ role: "system", content: system(trade, state) }].concat(history.map(m => ({ role: m.role, content: m.text })));
    let out;
    try {
      let r;
      try { r = await env.AI.run(MODEL, { messages, max_tokens: 300, temperature: 0.3, response_format: { type: "json_schema", json_schema: SCHEMA } }); }
      catch (e) { r = await env.AI.run(MODEL, { messages, max_tokens: 300, temperature: 0.3 }); }
      out = parseOut(r);
    } catch (e) {
      return json({ error: "ai_unavailable", detail: String(e && e.message || e).slice(0, 200) }, 503, origin);
    }
    // Guardrails
    let issue = cleanStr(out.issue, 80);
    if (issue && (NEG.test(issue) || NEG.test(last) && !state.issue)) issue = null;
    issue = state.issue || issue;
    const userText = userTurns.map(m => m.text.toLowerCase()).join(" \n ");
    let newAddr = cleanStr(out.address, 100);
    if (newAddr && newAddr !== state.address) { const nums = newAddr.match(/\d+/g); const firstWord = newAddr.toLowerCase().split(/[\s,]+/).find(x => x.length > 2); if (!(nums ? nums.every(n => userText.includes(n)) : (firstWord && userText.includes(firstWord)))) newAddr = null; }
    const address = newAddr || state.address;
    let newSlot = cleanStr(out.booked_slot, 60);
    if (newSlot && newSlot !== state.booked_slot) { const toks = (newSlot.toLowerCase().match(/tonight|today|tomorrow|morning|afternoon|evening|asap|now|anytime|any time|\d{1,2}(:\d\d)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|week/g) || []); if (!toks.length || !toks.every(t => userText.includes(t))) newSlot = null; }
    let slot = newSlot || state.booked_slot;
    let status = ["qualifying", "booked", "closed", "opted_out"].includes(out.status) ? out.status : "qualifying";
    let reply = cleanStr(out.reply, 320) || "Thanks for the reply. What's going on at the property so we can get the right tech to you?";
    if (status === "booked" && !(issue && address && slot)) { status = "qualifying"; if (/all set|booked/i.test(reply)) reply = "Got it."; }
    if (NEG.test(last) && !state.issue && /definitely help|we can help with that/i.test(reply)) reply = "No problem. What's going on at the property, so I can see if our team can help?";
    if (status === "booked") { const u0 = ["emergency", "urgent"].includes(out.urgency) || ["emergency", "urgent"].includes(state.urgency); reply = "You're all set. Our " + (u0 ? "on-call " : "") + "tech will call you " + slot.charAt(0).toLowerCase() + slot.slice(1) + " at this number about the " + issue.split(/,|;| - /)[0].trim().replace(/^./, c => c.toLowerCase()) + " at " + address + "."; }
    let urgency = ["emergency", "urgent", "standard"].includes(out.urgency) ? out.urgency : (issue ? (state.urgency || "standard") : null);
    let suggestions = Array.isArray(out.suggestions) ? out.suggestions.filter(s => typeof s === "string" && s.trim()).map(s => s.trim().slice(0, 48)).slice(0, 3) : [];
    const TIMEW = /tonight|today|tomorrow|morning|afternoon|evening|asap|now|anytime|am|pm|after|before|monday|tuesday|wednesday|thursday|friday|saturday|sunday/i;
    const dispatcherish = s => /\b(your|you need|you have|is this|do you have|what's going on)\b/i.test(s);
    suggestions = suggestions.filter(s => !dispatcherish(s));
    if (status === "qualifying") {
      const ask = !issue ? "What's going on at the property?" : (!address && !slot) ? "What's the service address, and when's the best time for a callback?" : !address ? "What's the service address?" : !slot ? "When's the best time for a callback?" : "";
      if (ask && !/\?/.test(reply)) reply = (reply.replace(/[\s.!]*$/, "") + ". " + ask).replace(/^\.\s*/, "");
      if (!issue) { if (suggestions.length < 2) suggestions = ({ hvac: ["Furnace isn't heating", "AC is blowing warm air", "Need a new system quote"], roof: ["Roof is leaking", "Storm damage to shingles", "Need a roof inspection"], resto: ["Water in the basement", "Mold on the walls", "Smoke damage cleanup"] })[trade]; }
      else if (!address) { if (suggestions.filter(s => /^\d+\s+\w+/.test(s)).length < 2) suggestions = slot ? ["412 W 3rd St", "1842 N Maple Ave", "88 Ridge Dr"] : ["412 W 3rd St, tomorrow morning", "1842 N Maple Ave, tonight", "88 Ridge Dr, after 5 PM"]; }
      else if (!slot) { if (!suggestions.some(s => TIMEW.test(s))) suggestions = ["Tonight after 6", "Tomorrow morning", "Anytime today"]; }
    }
    if (status !== "qualifying") suggestions = [];
    if (status !== "booked") slot = status === "qualifying" ? slot : null;
    return json({ reply, issue: issue || null, address: address || null, urgency, booked_slot: slot || null, status, suggestions, source: "ai" }, 200, origin);
  }
};
