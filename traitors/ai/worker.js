// Traitors Night - AI portrait proxy (Cloudflare Worker).
// It turns a player's selfie into a portrait in the same style as the game's avatars, using Google's Gemini image model.
// The API key lives only here, as the secret GEMINI_API_KEY, never in the game page.
//
// Settings (Worker > Settings > Variables and Secrets):
//   GEMINI_API_KEY  (secret, required)  your key from https://aistudio.google.com/apikey
//   GEMINI_MODEL    (text, optional)    default "gemini-2.5-flash-image"
//   ALLOWED_ORIGINS (text, optional)    comma-separated; default: the web page, the Android app and GitHub Pages

const REFS = ["a02", "a05", "a09"].map(n => "https://raw.githubusercontent.com/georgekarapiperov-ai/cef-cron-jobs/main/traitors/avatars/" + n + ".jpg");

const PROMPT = `Create a new portrait of the person in the FIRST image, in exactly the same style as the other reference images.
Style to copy: a professional studio portrait photograph, head and shoulders, centred, facing the camera, square format.
Warm golden studio lighting with soft shadows, shallow depth of field, rich warm colour grading.
Background: a hand-painted mottled canvas backdrop in warm brown and gold tones, like the references.
Most important: keep the person exactly recognisable. Same face, identity, age, gender, skin tone, hairstyle and hair colour,
eye shape, glasses, beard or make-up, and expression. Keep their own clothing, tidied up.
Photorealistic, natural skin, no painting effects. No text, no logo, no border, nobody else in the picture.`;

const b64 = buf => { let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "https://raw.githack.com,https://appassets.androidplatform.net,https://georgekarapiperov-ai.github.io").split(",").map(s => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin) || allowed.includes("*");
    const cors = { "Access-Control-Allow-Origin": ok ? origin : allowed[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
    const reply = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json" }, cors) });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method === "GET") return reply({ ok: true, service: "traitors-portrait", key: !!env.GEMINI_API_KEY });
    if (req.method !== "POST") return reply({ error: "method" }, 405);
    if (!ok) return reply({ error: "origin not allowed" }, 403);
    if (!env.GEMINI_API_KEY) return reply({ error: "GEMINI_API_KEY is not set" }, 500);

    let body;
    try { body = await req.json(); } catch { return reply({ error: "bad json" }, 400); }
    const img = body && typeof body.image === "string" ? body.image : "";
    if (!img || img.length > 2000000 || !/^[A-Za-z0-9+/=]+$/.test(img)) return reply({ error: "bad image" }, 400);

    const refs = await Promise.all(REFS.map(async u => { const r = await fetch(u, { cf: { cacheTtl: 86400, cacheEverything: true } }); return r.ok ? b64(await r.arrayBuffer()) : null; }));
    const parts = [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: img } }];
    for (const r of refs) if (r) parts.push({ inline_data: { mime_type: "image/jpeg", data: r } });

    const model = env.GEMINI_MODEL || "gemini-2.5-flash-image";
    const g = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } } })
    });
    const j = await g.json().catch(() => ({}));
    if (!g.ok) return reply({ error: "ai", status: g.status, detail: (j.error && j.error.message) || "" }, 502);
    const out = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const pic = out.find(p => (p.inlineData || p.inline_data));
    if (!pic) return reply({ error: "no image", detail: (out.find(p => p.text) || {}).text || "" }, 502);
    const d = pic.inlineData || pic.inline_data;
    return reply({ image: d.data, mime: d.mimeType || d.mime_type || "image/png" });
  }
};
