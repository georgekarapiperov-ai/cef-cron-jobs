// Drives the debug app on an emulator: start, camera and AI portrait, alerts while closed, links, back button, updates.
// Everything talks to a relay on this computer. Pictures of the screens are printed into the log as base64.
const { execFileSync } = require("child_process");
const http = require("http"), fs = require("fs"), path = require("path"), WebSocket = require("ws"), { WebSocketServer } = WebSocket, Aedes = require("aedes"), sharp = require("sharp"), { Duplex } = require("stream");
const PKG = "app.traitorsnight", HOME = "https://appassets.androidplatform.net/index.html", APK = process.argv[2], REL = process.argv[3];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 26 });
const sh = (...a) => adb("shell", ...a).toString().trim();
let failed = 0;
const check = (name, ok, more) => { console.log((ok ? "PASS  " : "FAIL  ") + name + (more !== undefined ? "  [" + String(more).slice(0, 300) + "]" : "")); if (!ok) failed++; };
async function until(f, ms = 20000) { const t = Date.now(); let r; do { try { r = await f(); } catch { r = null; } if (r) return r; await sleep(400); } while (Date.now() - t < ms); return r; }
async function shot(name) {
  const b = await sharp(adb("exec-out", "screencap", "-p")).resize({ width: 400 }).jpeg({ quality: 72 }).toBuffer();
  console.log("::group::shot " + name + "\nSHOT " + name + " " + b.toString("base64").replace(/.{3000}/g, "$&\nSHOT " + name + " ") + "\n::endgroup::");
}

// ---- the page inside the app, over the WebView's own debugging socket ----
let page = null;
async function attach() {
  if (page) page.close();
  page = await until(async () => {
    const pid = sh("pidof", PKG).split(" ")[0]; if (!pid) return null;
    adb("forward", "tcp:9333", "localabstract:webview_devtools_remote_" + pid);
    const list = await (await fetch("http://localhost:9333/json")).json();
    // the newest window: after a swipe the old one can stay in the list for a moment
    const t = list.find(x => x.type === "page" && x.url.startsWith("https://appassets") && JSON.parse(x.description || "{}").attached !== false); if (!t) return null;
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.on("open", ok); ws.on("error", no); });
    let n = 0; const wait = new Map();
    ws.on("message", m => { m = JSON.parse(m); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if (w) w(m); } else if (m.method === "Runtime.exceptionThrown") check("no page errors", false, JSON.stringify(m.params.exceptionDetails.exception || m.params.exceptionDetails.text)); });
    ws.on("close", () => { for (const w of wait.values()) w({ error: { message: "window closed" } }); wait.clear(); });
    const cmd = (method, params) => new Promise((ok, no) => { if (ws.readyState !== 1) return no(new Error("window closed")); const id = ++n; wait.set(id, m => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const p = {
      close: () => ws.close(),
      evaluate: async (f, a) => { const r = await cmd("Runtime.evaluate", { expression: "(" + f + ")(" + JSON.stringify(a) + ")", awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text).slice(0, 400)); return r.result.value; },
      click: sel => p.evaluate(s => { const e = document.querySelector(s); if (!e || e.disabled || !e.offsetParent && getComputedStyle(e).position !== "fixed" && !e.getClientRects().length) throw new Error("can't click " + s); e.click(); }, sel),
      fill: (sel, v) => p.evaluate(([s, v]) => { const e = document.querySelector(s); e.focus(); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [sel, v]),
      text: sel => p.evaluate(s => document.querySelector(s).textContent, sel),
      url: () => p.evaluate(() => location.href),
      goto: async url => { await cmd("Page.navigate", { url }); await sleep(500); await until(() => p.evaluate(() => document.readyState === "complete")); }
    };
    await cmd("Runtime.enable"); await cmd("Page.enable"); return p;
  }, 40000);
  if (!page) throw new Error("no window to attach to");
  return page;
}

// ---- relay, alerts, release files ----
const aedes = typeof Aedes === "function" ? new Aedes() : new Aedes.Aedes();
new WebSocketServer({ port: 8899, handleProtocols: s => (s.has("mqtt") ? "mqtt" : false) }).on("connection", s => {
  const d = new Duplex({ read() {}, write(c, e, cb) { s.readyState === 1 ? s.send(c, cb) : cb(); }, final(cb) { s.close(); cb(); } });
  s.on("message", m => d.push(m)); s.on("close", () => { d.push(null); d.destroy(); }); s.on("error", () => {}); aedes.handle(d);
});
const listeners = new Map(); let release = null, n = 0;
http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
  const m = u.pathname.match(/^\/ntfy\/([^/]+)\/json$/);
  if (m) { r.writeHead(200, cors); r.write(JSON.stringify({ event: "open" }) + "\n"); listeners.set(m[1], r); q.on("close", () => { if (listeners.get(m[1]) === r) listeners.delete(m[1]); }); return; }
  if (u.pathname.startsWith("/release/") && release) { const f = path.join(release, path.basename(u.pathname)); if (fs.existsSync(f)) { r.writeHead(200); return fs.createReadStream(f).pipe(r); } }
  r.writeHead(u.pathname.startsWith("/ntfy") ? 200 : 404, cors); r.end();
}).listen(8898);
const push = (topic, title, message, click) => listeners.get(topic).write(JSON.stringify({ id: "m" + ++n, time: Math.floor(Date.now() / 1000), event: "message", topic, title, message, click }) + "\n");

(async () => {
  adb("reverse", "tcp:8898", "tcp:8898"); adb("reverse", "tcp:8899", "tcp:8899");
  adb("install", "-r", APK);
  // Google Play services update themselves on a new emulator, and Android then closes every app that uses their emoji font
  sh("pm", "disable-user", "--user", "0", "com.google.android.gms");
  // a slow emulator likes to say that its own launcher hangs; that window would take the back button away from the game
  sh("settings", "put", "global", "hide_error_dialogs", "1"); sh("input", "keyevent", "3"); await sleep(15000);
  sh("am", "broadcast", "-a", "android.intent.action.CLOSE_SYSTEM_DIALOGS"); sh("logcat", "-c");
  console.log("webview:", sh("dumpsys webviewupdate | grep -i 'current webview'"));
  const start = (...x) => sh("am", "start", "-W", "-n", PKG + "/.MainActivity", ...x);
  start("--es", "release", "http://localhost:8898/release/");
  await attach();
  await until(() => page.evaluate(() => !!document.querySelector("#joinBtn")));
  await sleep(2500); await shot("home");
  check("starts from the files inside the app", (await page.url()).startsWith(HOME), await page.url());
  check("fonts are inside the app", await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some(f => /Cinzel/.test(f.family) && f.status === "loaded"); }));
  check("no install button inside the app", await page.evaluate(() => document.querySelector("#installBtn").hidden));
  check("nothing under the status bar", (await page.evaluate(() => innerHeight * devicePixelRatio)) < Number(sh("wm size").match(/x(\d+)/)[1]) - 40);
  const q = "?broker=" + encodeURIComponent("ws://localhost:8899") + "&ntfy=" + encodeURIComponent("http://localhost:8898/ntfy");
  await page.goto(HOME + q);

  // camera with the live AI filter
  sh("pm", "grant", PKG, "android.permission.CAMERA");
  await page.click("#camBtn");
  const live = await until(() => page.evaluate(() => !document.querySelector("#camLive").hidden), 25000);
  check("camera opens", live, await page.text("#camMsg"));
  check("AI loads from inside the app", await until(() => page.evaluate(() => window.TNPortrait && TNPortrait.ready()), 60000));
  await sleep(1500); await shot("camera");
  const made = await page.evaluate(async () => { const c = document.createElement("canvas"), i = new Image(); i.src = "avatars/a05.jpg"; await i.decode(); c.width = c.height = 480; const x = c.getContext("2d"); x.fillStyle = "#cfd8dc"; x.fillRect(0, 0, 480, 480); x.drawImage(i, 90, 90, 390, 390); const t = performance.now(), r = await TNPortrait.make(c, "red"); return { ms: Math.round(performance.now() - t), len: r.url.length, face: !!r.face }; });
  check("AI finds the person and paints the portrait", made.face && made.len > 5000 && made.len < 90000, JSON.stringify(made));

  // back button closes what is open, then leaves the game running
  sh("input", "keyevent", "4"); check("back closes the camera page", await until(() => page.evaluate(() => document.querySelector("#camSheet").hidden), 5000));
  await page.click("[data-rules]"); await sleep(400); await shot("rules");
  sh("input", "keyevent", "4"); check("back closes the Rule Book", await until(() => page.evaluate(() => document.querySelector("#ruleSheet").hidden), 5000));

  // a bot is a hidden copy of the page with a seat of its own: it must start inside the app too
  check("a bot's seat starts inside the app", await page.evaluate(() => new Promise(done => {
    const f = document.createElement("iframe"), on = [], end = ok => { f.remove(); for (const k of Object.keys(localStorage)) if (k.startsWith("trb:")) localStorage.removeItem(k); done(ok); };
    f.tnSeat = { id: "testbot001", room: "TSTAA", name: "Raven", av: 1, q: location.search, on: false, line: () => ({ on(ev) { on.push(ev); if (on.length === 3) setTimeout(() => end(true), 300); }, subscribe() {}, publish() {}, end() {} }) };
    f.style.display = "none"; f.src = location.pathname + "?seat=testbot001"; document.body.append(f); setTimeout(() => end(false), 25000);
  })));
  check("creating a server is in sight on the front page", await page.evaluate(() => { const r = document.querySelector("#joinBtn").getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight; }));

  // a seat and its alerts
  await page.fill("#nameInput", "Host"); await page.click("#avPick button[data-av]:not([disabled])"); await page.click("#joinBtn");
  check("creates a server and joins it", await until(() => page.evaluate(() => !document.querySelector("#roomView").hidden), 20000), await page.text("#homeErr"));
  await sleep(1200); await shot("lobby");
  const room = await page.evaluate(() => new URLSearchParams(location.search).get("room")), topic = await page.evaluate(() => localStorage.getItem("trt:nt"));
  if (Number(sh("getprop ro.build.version.sdk")) >= 33) sh("pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS");
  sh("dumpsys", "deviceidle", "whitelist", "+" + PKG);
  await page.evaluate(([t]) => TNApp.alertsOn(t, "http://localhost:8898/ntfy"), [topic]);
  check("listens for alerts", await until(() => listeners.has(topic)));
  check("the page knows alerts are on", (await page.evaluate(() => TNApp.alertsState())) === "on");
  sh("input", "keyevent", "3"); await sleep(1500);
  const link = g => "https://example.com/index.html?room=" + room + "&g=" + g, notes = () => sh("dumpsys notification --noredact").split("mArchive")[0];
  push(topic, "Night falls", "Everybody close your eyes.", link("g1"));
  check("alert shows while the game is in the background", await until(() => notes().includes("Everybody close your eyes.")));
  sh("cmd", "statusbar", "expand-notifications"); await sleep(1500); await shot("alert"); sh("cmd", "statusbar", "collapse");
  await page.evaluate(([r]) => TNApp.mute(r, "g1"), [room]); await sleep(300);
  push(topic, "Voting is open", "muted-one", link("g1")); push(topic, "Voting is open", "other-game", link("g2"));
  check("the next game's alert shows", await until(() => notes().includes("other-game")));
  check("a finished game stays silent", !notes().includes("muted-one"));

  // swiped away: the listener keeps going, a tap opens the server again
  sh("am", "stack", "list"); const task = (sh("am stack list").match(new RegExp("taskId=(\\d+): " + PKG)) || [])[1]; if (task) sh("am", "stack", "remove", task); await sleep(2500);
  if (!listeners.has(topic)) await until(() => listeners.has(topic), 60000);
  push(topic, "Morning in the castle", "closed-app", link("g2"));
  check("alert shows after the game was swiped away", await until(() => notes().includes("closed-app")), "task " + task);
  start("--es", "click", link("g2")); await attach();
  check("a tap on the alert opens that server", await until(() => page.evaluate(r => new URLSearchParams(location.search).get("room") === r, room)), await page.url());

  // links from the web page
  adb("shell", "am start -W -a android.intent.action.VIEW -d 'traitorsnight://open?room=ABCDE' " + PKG);
  check("a link opens its server in the app", await until(() => page.evaluate(() => new URLSearchParams(location.search).get("room") === "ABCDE")), await page.url());
  adb("shell", "am start -W -a android.intent.action.VIEW -d 'traitorsnight://open?room=ABCDE&move=" + "A".repeat(60) + "' " + PKG); await sleep(1500);
  const top = () => { sh("uiautomator dump /sdcard/w.xml"); return sh("cat /sdcard/w.xml"); };
  check("moving a seat asks first", /Move a seat into this app/.test(top())); await shot("move"); sh("input", "keyevent", "4");

  // the seat is still there after a full stop
  sh("am", "force-stop", PKG); start(); await attach();
  check("reopens the last server by itself", await until(() => page.evaluate(r => new URLSearchParams(location.search).get("room") === r, room)), await page.url());

  // many cold starts in a row
  for (let i = 0; i < 4; i++) { sh("am", "force-stop", PKG); start(); await sleep(5000); const pid = sh("pidof", PKG); await sleep(4000); let now = ""; try { now = sh("pidof", PKG); } catch {} if (!pid || now !== pid) { check("stays open after start " + (i + 1), false, pid + " -> " + now); break; } }
  await attach();

  // updates: a wrong signature is refused, the right one is loaded
  const before = await page.evaluate(() => TNApp.build()), bad = fs.mkdtempSync("/tmp/bad-");
  for (const f of fs.readdirSync(REL)) fs.copyFileSync(path.join(REL, f), path.join(bad, f));
  const z = fs.readdirSync(bad).find(f => f.endsWith(".zip")); fs.appendFileSync(path.join(bad, z), "x");
  release = bad; sh("am", "force-stop", PKG); sh("logcat", "-c"); start(); await attach();
  check("a changed update is refused", await until(() => sh("logcat -d -s TraitorsFiles").includes("wrong signature"), 30000)); check("and the old files stay", (await page.evaluate(() => TNApp.build())) === before);
  release = REL;
  for (let i = 1; i <= 4; i++) {
    sh("am", "force-stop", PKG); sh("run-as " + PKG + " sed -i 's/name=\"web\" value=\"[0-9]*\"/name=\"web\" value=\"0\"/' shared_prefs/app.xml"); start(); await attach();
    check("a real update is announced (" + i + ")", await until(() => page.evaluate(() => !document.querySelector("#updBar").hidden), 30000)); if (i === 1) await shot("update");
    await page.click("#updBtn").catch(e => { if (e.message !== "window closed") throw e; }); // the page goes away while it answers
    await sleep(1500); await attach();
    check("and loads (" + i + ")", await until(() => page.evaluate(b => TNApp.build() > b && !!window.__fromUpdate, before), 20000), await page.evaluate(() => TNApp.build()));
  }

  // installed again over the old one: alerts go on
  await page.evaluate(t => TNApp.alertsOn(t, "http://localhost:8898/ntfy"), topic); await until(() => listeners.has(topic));
  listeners.clear(); adb("install", "-r", APK);
  check("alerts go on after an app update", await until(() => listeners.has(topic), 60000));
  start(); await attach(); await page.evaluate(() => TNApp.alertsOff()); listeners.clear(); await sleep(2000);
  check("alerts can be turned off", !sh("dumpsys activity services " + PKG).includes("AlertService}") && !listeners.has(topic));
  const crash = sh("logcat -d -b crash | tail -30"); check("no crashes", !crash.includes(PKG), crash.slice(0, 1500));
})().catch(e => { console.log("FAIL ", e.stack); failed++; }).finally(async () => {
  // force-stops, swipes and new installs are the test's own doing; anything else ended the app by itself
  try { const ex = sh("dumpsys activity exit-info " + PKG).split("ApplicationExitInfo #").slice(1).filter(x => !/USER.?REQUESTED|USER.?STOPPED|PACKAGE.?UPDATED/i.test(x) && x.includes("process=" + PKG + " ")); check("never closed by itself", !ex.length, ex.map(x => x.replace(/\s+/g, " ").slice(0, 700)).join("\n")); } catch (e) { console.log("exit-info", e.message); }
  if (failed) { try { console.log(sh("logcat -d -b main,system,crash | grep -E 'ActivityManager: (Killing|Process|ANR)|lowmemorykiller|F DEBUG|F libc|FATAL|am_crash' | tail -60")); console.log(sh("dumpsys activity exit-info " + PKG).slice(0, 6000)); await shot("end"); console.log(sh("logcat -d -s TraitorsAlerts TraitorsFiles AndroidRuntime chromium | tail -60")); } catch {} }
  console.log(failed ? failed + " checks failed" : "all checks passed"); process.exit(failed ? 1 : 0);
});
