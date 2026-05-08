import { useState, useRef, useCallback } from "react";

const FRESHNESS_COLORS = {
  Fresh: { badge: "#00e5a0", bg: "rgba(0,229,160,0.1)", border: "rgba(0,229,160,0.3)" },
  Good: { badge: "#34d399", bg: "rgba(52,211,153,0.08)", border: "rgba(52,211,153,0.3)" },
  Overripe: { badge: "#ffbe3d", bg: "rgba(255,190,61,0.08)", border: "rgba(255,190,61,0.3)" },
  "Slightly Rotten": { badge: "#ff6b6b", bg: "rgba(255,107,107,0.08)", border: "rgba(255,107,107,0.3)" },
  Rotten: { badge: "#ff4444", bg: "rgba(255,68,68,0.08)", border: "rgba(255,68,68,0.3)" },
};

const ACTION_STYLES = {
  eat: { color: "#00e5a0", bg: "rgba(0,229,160,0.06)", border: "rgba(0,229,160,0.2)", icon: "✅" },
  warn: { color: "#ffbe3d", bg: "rgba(255,190,61,0.06)", border: "rgba(255,190,61,0.2)", icon: "⚠️" },
  discard: { color: "#ff6b6b", bg: "rgba(255,107,107,0.06)", border: "rgba(255,107,107,0.2)", icon: "🚫" },
};

const LOADING_MSGS = [
  "Sending image to Claude AI...",
  "Examining color and texture...",
  "Detecting mold and decay patterns...",
  "Assessing ripeness stage...",
  "Computing freshness score...",
  "Generating detailed report...",
];

export default function FreshSenseAI() {
  const [image, setImage] = useState(null); // { src, base64, type }
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadMsg, setLoadMsg] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [confWidth, setConfWidth] = useState(0);
  const fileRef = useRef();
  const msgIntervalRef = useRef();

  const handleFile = useCallback((file) => {
    if (!file || !file.type.startsWith("image/")) {
      setError("Please upload an image file (JPG, PNG, WebP).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("File too large. Max 10MB.");
      return;
    }
    setError("");
    setResult(null);
    setConfWidth(0);
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target.result;
      const base64 = src.split(",")[1];
      setImage({ src, base64, type: file.type });
    };
    reader.readAsDataURL(file);
  }, []);

  const reset = () => {
    setImage(null);
    setResult(null);
    setError("");
    setConfWidth(0);
    if (fileRef.current) fileRef.current.value = "";
  };

  const analyze = async () => {
    if (!image || loading) return;
    setLoading(true);
    setError("");
    setResult(null);
    setConfWidth(0);

    let mi = 0;
    setLoadMsg(LOADING_MSGS[0]);
    msgIntervalRef.current = setInterval(() => {
      mi = (mi + 1) % LOADING_MSGS.length;
      setLoadMsg(LOADING_MSGS[mi]);
    }, 900);

    try {
      const prompt = `You are an expert fruit and vegetable freshness analyst with computer vision capabilities. Carefully examine this image and assess the freshness/quality of the produce shown.

Look for: color uniformity, surface blemishes, mold growth, bruising, shriveling, dark spots, decay, skin condition, moisture loss, and overall ripeness stage.

Respond ONLY with a valid JSON object, no markdown, no extra text:

{
  "fruit": "exact name of the fruit or vegetable you see",
  "emoji": "single most appropriate emoji",
  "freshness_label": "MUST be exactly one of: Fresh / Good / Overripe / Slightly Rotten / Rotten",
  "confidence": integer between 60 and 97,
  "shelf_life": "realistic estimate like '7-10 days' or 'Discard now'",
  "visual_signs": "what you actually see, max 7 words",
  "color_score": "one of: Excellent / Good / Fading / Poor / Bad",
  "texture_score": "one of: Firm / Slightly Soft / Soft / Very Soft / Decayed",
  "ripeness_score": "one of: Unripe / Optimal / Ripe / Overripe / Rotten",
  "action": "one of: Safe to Eat / Consume Soon / Consume Today or Discard / Discard Immediately",
  "action_level": "one of: eat / warn / discard",
  "ai_observation": "2-3 sentences describing specific visual evidence you see — mention exact details like color patches, visible mold, skin wrinkles, bruise marks, surface gloss etc.",
  "nutrition": "1-2 sentence nutrition highlight for this specific fruit/vegetable"
}`;

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: image.type, data: image.base64 } },
              { type: "text", text: prompt }
            ]
          }]
        })
      });

      if (!response.ok) {
        const ed = await response.json().catch(() => ({}));
        throw new Error(ed.error?.message || `API error ${response.status}`);
      }

      const data = await response.json();
      const text = data.content.map(b => b.text || "").join("");
      const clean = text.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      setResult(parsed);

      const conf = Math.min(97, Math.max(50, parseInt(parsed.confidence) || 75));
      setTimeout(() => setConfWidth(conf), 100);

      setHistory(prev => [{
        emoji: parsed.emoji || "🍎",
        name: parsed.fruit || "Unknown",
        status: parsed.freshness_label,
        conf,
        level: parsed.action_level,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      }, ...prev].slice(0, 10));

    } catch (e) {
      setError("Analysis failed: " + e.message);
    } finally {
      clearInterval(msgIntervalRef.current);
      setLoading(false);
    }
  };

  const fColors = result ? (FRESHNESS_COLORS[result.freshness_label] || FRESHNESS_COLORS["Overripe"]) : null;
  const aStyle = result ? (ACTION_STYLES[result.action_level] || ACTION_STYLES["warn"]) : null;
  const conf = result ? Math.min(97, Math.max(50, parseInt(result.confidence) || 75)) : 0;

  return (
    <div style={{ fontFamily: "'DM Sans', 'Segoe UI', sans-serif", background: "#080b10", minHeight: "100vh", color: "#e8ecf5" }}>
      {/* BG glow */}
      <div style={{ position: "fixed", inset: 0, background: "radial-gradient(ellipse 80% 50% at 20% -10%, rgba(0,229,160,0.07) 0%, transparent 60%), radial-gradient(ellipse 60% 40% at 80% 100%, rgba(94,170,255,0.05) 0%, transparent 60%)", pointerEvents: "none", zIndex: 0 }} />

      {/* Nav */}
      <div style={{ background: "rgba(8,11,16,0.92)", backdropFilter: "blur(20px)", borderBottom: "1px solid rgba(255,255,255,0.06)", padding: "0 24px", height: 56, display: "flex", alignItems: "center", justifyContent: "space-between", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ fontSize: "1.05rem", fontWeight: 800, letterSpacing: "-0.03em", background: "linear-gradient(90deg,#00e5a0,#5eaaff)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>FreshSense AI</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: "0.62rem", color: "#5a6478" }}>Powered by Claude Vision</span>
          <span style={{ fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#00e5a0", background: "rgba(0,229,160,0.08)", border: "1px solid rgba(0,229,160,0.2)", padding: "3px 10px", borderRadius: 20 }}>AI-Powered</span>
        </div>
      </div>

      <div style={{ maxWidth: 980, margin: "0 auto", padding: "28px 16px", position: "relative", zIndex: 1 }}>
        {/* Hero */}
        <div style={{ textAlign: "center", padding: "28px 0 26px" }}>
          <h1 style={{ fontSize: "clamp(1.8rem,5vw,2.8rem)", fontWeight: 800, letterSpacing: "-0.05em", lineHeight: 1.05, marginBottom: 10 }}>
            Fruit Freshness<br />
            <span style={{ background: "linear-gradient(90deg,#00e5a0,#5eaaff)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>AI Detection</span>
          </h1>
          <p style={{ color: "#8a96aa", fontSize: "0.88rem", lineHeight: 1.7, maxWidth: 460, margin: "0 auto" }}>
            Upload any fruit or vegetable photo — Claude AI actually sees your image and accurately detects freshness, rot, mold, and quality.
          </p>
        </div>

        {/* Main Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>

          {/* Upload Card */}
          <div style={{ background: "#0e1219", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 18, padding: 22, position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,229,160,0.3),transparent)" }} />

            <div style={{ fontSize: "0.62rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#5a6478", marginBottom: 16, display: "flex", alignItems: "center", gap: 7 }}>
              <span style={{ width: 14, height: 1, background: "#00e5a0", opacity: 0.5, display: "inline-block" }} />
              Upload Image
            </div>

            {/* Drop Zone */}
            {!image && (
              <div
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); }}
                onClick={() => fileRef.current?.click()}
                style={{ border: `1.5px dashed ${dragging ? "#00e5a0" : "rgba(255,255,255,0.1)"}`, borderRadius: 12, padding: "36px 20px", textAlign: "center", cursor: "pointer", background: dragging ? "rgba(0,229,160,0.04)" : "rgba(255,255,255,0.015)", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, minHeight: 160, justifyContent: "center", transition: "all 0.25s" }}>
                <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={e => { if (e.target.files[0]) handleFile(e.target.files[0]); }} />
                <div style={{ fontSize: "2.2rem" }}>📷</div>
                <div style={{ fontSize: "0.9rem", fontWeight: 500 }}>Drop fruit image or click to browse</div>
                <div style={{ fontSize: "0.72rem", color: "#5a6478" }}>JPG · PNG · WebP · Max 10MB</div>
              </div>
            )}

            {/* Preview */}
            {image && (
              <div style={{ position: "relative", marginTop: 4 }}>
                <img src={image.src} alt="preview" style={{ width: "100%", borderRadius: 10, maxHeight: 210, objectFit: "cover", border: "1px solid rgba(255,255,255,0.06)", display: "block" }} />
                <button onClick={reset} style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.8)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 7, width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 13, color: "#e8ecf5" }}>✕</button>
              </div>
            )}

            {/* Loading */}
            {loading && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "22px 0" }}>
                <div style={{ width: 50, height: 50, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.08)", borderTopColor: "#00e5a0", borderRightColor: "#5eaaff", animation: "spin 0.9s linear infinite" }} />
                <div style={{ fontSize: "0.78rem", color: "#8a96aa", textAlign: "center", lineHeight: 1.6 }}>
                  <span style={{ color: "#00e5a0", fontWeight: 600 }}>Claude AI is analyzing...</span><br />{loadMsg}
                </div>
              </div>
            )}

            {/* Analyze Button */}
            <button
              onClick={analyze}
              disabled={!image || loading}
              style={{ width: "100%", marginTop: 14, background: !image || loading ? "rgba(255,255,255,0.05)" : "linear-gradient(90deg,#00e5a0,#5eaaff)", border: "none", borderRadius: 10, color: !image || loading ? "#5a6478" : "#060a0f", fontSize: "0.88rem", fontWeight: 700, padding: "13px", cursor: !image || loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 9, letterSpacing: "0.02em", transition: "all 0.25s" }}>
              🔬 Analyze with Claude AI
            </button>

            {error && (
              <div style={{ marginTop: 12, padding: "11px 14px", borderRadius: 10, background: "rgba(255,107,107,0.07)", border: "1px solid rgba(255,107,107,0.2)", fontSize: "0.8rem", color: "#fca5a5", lineHeight: 1.5 }}>{error}</div>
            )}

            {/* Supported chips */}
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: "0.62rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#5a6478", marginBottom: 10 }}>Works with any produce</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {["🍎 Apple","🍌 Banana","🍊 Orange","🥭 Mango","🍇 Grapes","🍓 Strawberry","🍍 Pineapple","🍅 Tomato","🥕 Carrot","🥒 Cucumber","🍋 Lemon","🍉 Watermelon"].map(c => (
                  <span key={c} style={{ padding: "4px 10px", borderRadius: 20, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", fontSize: "0.72rem", color: "#5a6478" }}>{c}</span>
                ))}
              </div>
            </div>
          </div>

          {/* Results Card */}
          <div style={{ background: "#0e1219", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 18, padding: 22, position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, background: "linear-gradient(90deg,transparent,rgba(94,170,255,0.3),transparent)" }} />

            <div style={{ fontSize: "0.62rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#5a6478", marginBottom: 16, display: "flex", alignItems: "center", gap: 7 }}>
              <span style={{ width: 14, height: 1, background: "#5eaaff", opacity: 0.5, display: "inline-block" }} />
              Analysis Results
            </div>

            {!result && !loading && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 320, gap: 12, color: "#5a6478", textAlign: "center", padding: 20 }}>
                <div style={{ fontSize: "3rem", opacity: 0.15, filter: "grayscale(1)" }}>🔍</div>
                <p style={{ fontSize: "0.8rem", maxWidth: 160, lineHeight: 1.6 }}>Upload a fruit or vegetable photo to get real AI analysis</p>
              </div>
            )}

            {loading && !result && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 320, gap: 14, color: "#5a6478" }}>
                <div style={{ fontSize: "0.82rem", color: "#8a96aa" }}>Waiting for Claude AI response...</div>
              </div>
            )}

            {result && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {/* Fruit Header */}
                <div style={{ display: "flex", alignItems: "center", gap: 14, padding: 14, borderRadius: 12, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                  <div style={{ fontSize: "2.8rem", lineHeight: 1, filter: "drop-shadow(0 4px 12px rgba(0,0,0,0.4))" }}>{result.emoji || "🍎"}</div>
                  <div>
                    <div style={{ fontSize: "1.2rem", fontWeight: 800, letterSpacing: "-0.03em" }}>{result.fruit || "Unknown"}</div>
                    <div style={{ display: "inline-flex", alignItems: "center", fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", padding: "4px 10px", borderRadius: 20, border: `1px solid ${fColors.border}`, background: fColors.bg, color: fColors.badge, marginTop: 5 }}>
                      {result.freshness_label}
                    </div>
                  </div>
                </div>

                {/* Confidence */}
                <div style={{ padding: "12px 14px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                    <span style={{ fontSize: "0.72rem", color: "#8a96aa" }}>AI Confidence Score</span>
                    <span style={{ fontSize: "1.1rem", fontWeight: 800 }}>{conf}%</span>
                  </div>
                  <div style={{ height: 7, borderRadius: 4, background: "#141821" }}>
                    <div style={{ height: "100%", borderRadius: 4, background: "linear-gradient(90deg,#00e5a0,#5eaaff)", width: confWidth + "%", transition: "width 1.4s cubic-bezier(.23,1,.32,1)" }} />
                  </div>
                </div>

                {/* Info Grid */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {[["Fruit / Veg", result.fruit], ["Freshness", result.freshness_label], ["Visual Signs", result.visual_signs], ["Shelf Life", result.shelf_life]].map(([label, val]) => (
                    <div key={label} style={{ padding: "11px 13px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div style={{ fontSize: "0.6rem", color: "#5a6478", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 4 }}>{label}</div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 500, lineHeight: 1.4 }}>{val || "—"}</div>
                    </div>
                  ))}
                </div>

                {/* Meters */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                  {[["#00e5a0", result.color_score, "Color"], ["#5eaaff", result.texture_score, "Texture"], ["#ffbe3d", result.ripeness_score, "Ripeness"]].map(([color, val, lbl]) => (
                    <div key={lbl} style={{ padding: "11px 10px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", textAlign: "center" }}>
                      <div style={{ fontSize: "0.95rem", fontWeight: 800, color, marginBottom: 3 }}>{val || "—"}</div>
                      <div style={{ fontSize: "0.58rem", color: "#5a6478", textTransform: "uppercase", letterSpacing: "0.08em" }}>{lbl}</div>
                    </div>
                  ))}
                </div>

                {/* Action */}
                <div style={{ padding: "12px 14px", borderRadius: 10, display: "flex", alignItems: "flex-start", gap: 10, fontSize: "0.82rem", fontWeight: 500, border: `1px solid ${aStyle.border}`, background: aStyle.bg, color: aStyle.color, lineHeight: 1.5 }}>
                  <span style={{ fontSize: "1.1rem", marginTop: 1, flexShrink: 0 }}>{aStyle.icon}</span>
                  <span>{result.action}</span>
                </div>

                {/* AI Observation */}
                <div style={{ padding: "12px 14px", borderRadius: 10, background: "rgba(0,229,160,0.04)", border: "1px solid rgba(0,229,160,0.15)", fontSize: "0.8rem", color: "#8a96aa", lineHeight: 1.7 }}>
                  <div style={{ fontSize: "0.6rem", color: "#00e5a0", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 5 }}>🤖 Claude AI Observation</div>
                  {result.ai_observation}
                </div>

                {/* Nutrition */}
                <div style={{ padding: "12px 14px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", fontSize: "0.8rem", color: "#8a96aa", lineHeight: 1.65 }}>
                  <div style={{ fontSize: "0.6rem", color: "#e8ecf5", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 5 }}>Nutrition</div>
                  {result.nutrition}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* How it works */}
        <div style={{ marginTop: 32, paddingTop: 26, borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <div style={{ fontSize: "1rem", fontWeight: 800, letterSpacing: "-0.03em", marginBottom: 3 }}>How it works</div>
          <div style={{ fontSize: "0.78rem", color: "#5a6478", marginBottom: 16 }}>Real Claude AI vision — not fake pixel tricks</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(155px,1fr))", gap: 10 }}>
            {[["01","Upload Image","Select any fruit or vegetable photo from your device."],["02","Claude Vision","Claude AI visually inspects color, texture, mold, bruising, and decay."],["03","Deep Analysis","AI understands actual decay patterns and ripeness — not just average color."],["04","Accurate Results","Real confidence, shelf life, visual signs, and action advice instantly."]].map(([n,t,d]) => (
              <div key={n} style={{ padding: 15, borderRadius: 13, background: "#0e1219", border: "1px solid rgba(255,255,255,0.06)" }}>
                <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "rgba(0,229,160,0.15)", marginBottom: 6 }}>{n}</div>
                <div style={{ fontSize: "0.82rem", fontWeight: 600, marginBottom: 3 }}>{t}</div>
                <div style={{ fontSize: "0.73rem", color: "#5a6478", lineHeight: 1.55 }}>{d}</div>
              </div>
            ))}
          </div>
        </div>

        {/* History */}
        <div style={{ marginTop: 28, paddingTop: 24, borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: "1rem", fontWeight: 800, letterSpacing: "-0.03em" }}>Prediction History</div>
              <div style={{ fontSize: "0.78rem", color: "#5a6478" }}>Session log</div>
            </div>
            <div style={{ fontSize: "0.74rem", color: "#5a6478" }}>{history.length} {history.length === 1 ? "analysis" : "analyses"}</div>
          </div>
          {history.length === 0 ? (
            <div style={{ textAlign: "center", padding: 18, color: "#5a6478", fontSize: "0.8rem" }}>No predictions yet.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {history.map((h, i) => {
                const hColor = { eat: "#00e5a0", warn: "#ffbe3d", discard: "#ff6b6b" }[h.level] || "#5a6478";
                return (
                  <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", borderRadius: 10, background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.06)", fontSize: "0.79rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span>{h.emoji}</span>
                      <div>
                        <div style={{ fontWeight: 600 }}>{h.name}</div>
                        <div style={{ fontSize: "0.7rem", color: "#5a6478" }}>{h.status}</div>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 9, color: "#5a6478", fontSize: "0.72rem" }}>
                      <span style={{ color: hColor, fontWeight: 700 }}>{h.conf}%</span>
                      <span>{h.time}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div style={{ textAlign: "center", padding: 26, color: "#5a6478", fontSize: "0.72rem", borderTop: "1px solid rgba(255,255,255,0.06)", marginTop: 32, position: "relative", zIndex: 1, lineHeight: 2 }}>
        <div style={{ fontWeight: 800, background: "linear-gradient(90deg,#00e5a0,#5eaaff)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", display: "block", marginBottom: 3, fontSize: "0.9rem" }}>FreshSense AI</div>
        Fruit & Vegetable Freshness Detection · Powered by Claude Vision API<br />
        Real AI Analysis · Accurate Classification · No Fake Pixel Tricks
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
