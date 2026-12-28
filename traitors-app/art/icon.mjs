// draws the app icon (a hooded Traitor in front of crossed daggers) into every size the app and the web page need
// run: node traitors-app/art/icon.mjs   (needs playwright)
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const HERE = dirname(fileURLToPath(import.meta.url)), RES = join(HERE, "../app/src/main/res"), WEB = join(HERE, "../../traitors");
const defs = `<defs>
<radialGradient id="bg" cx="50%" cy="40%" r="72%"><stop offset="0" stop-color="#a3151d"/><stop offset=".55" stop-color="#5b0c13"/><stop offset="1" stop-color="#1c060a"/></radialGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe7a6"/><stop offset=".5" stop-color="#d8a63f"/><stop offset="1" stop-color="#8a5c17"/></linearGradient>
<linearGradient id="steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff6dc"/><stop offset=".5" stop-color="#e7c987"/><stop offset=".5" stop-color="#b98d45"/><stop offset="1" stop-color="#8d6325"/></linearGradient>
<linearGradient id="cloak" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3d1b22"/><stop offset=".45" stop-color="#1b0b10"/><stop offset="1" stop-color="#080305"/></linearGradient>
<radialGradient id="eye"><stop offset="0" stop-color="#fff0b0"/><stop offset=".35" stop-color="#ffb02e"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></radialGradient></defs>`;
const dagger = `<g><path d="M54 15 L57.4 24 L56.6 61 H51.4 L50.6 24 Z" fill="url(#steel)"/><rect x="43" y="61" width="22" height="4.4" rx="2.2" fill="url(#gold)"/><rect x="51.6" y="65" width="4.8" height="13" rx="2" fill="#6b3a16"/><circle cx="54" cy="80.5" r="3.6" fill="url(#gold)"/></g>`;
const daggers = `<g transform="translate(0 2)"><g transform="rotate(-42 54 54) translate(0 -2)">${dagger}</g><g transform="rotate(42 54 54) translate(0 -2)">${dagger}</g></g>`;
const cloakPath = "M54 27 C41 28 35.5 40 36 53 C36 60 31.5 63 27.5 68 C22.5 74 19.5 88 18 128 H90 C88.5 88 85.5 74 80.5 68 C76.5 63 72 60 72 53 C72.5 40 67 28 54 27 Z";
const face = "M54 36 C46 37 43 45 43.4 53.5 C44 61 49 67.5 54 69.5 C59 67.5 64 61 64.6 53.5 C65 45 62 37 54 36 Z";
const figure = `<path d="${cloakPath}" fill="url(#cloak)" stroke="#d8a63f" stroke-width="1.5" stroke-linejoin="round"/><path d="${face}" fill="#030102" stroke="#d8a63f" stroke-opacity=".55" stroke-width=".9"/>
<g fill="url(#eye)"><ellipse cx="49.4" cy="53" rx="4.4" ry="3.3"/><ellipse cx="58.6" cy="53" rx="4.4" ry="3.3"/></g><path d="M46.9 51.7 L51.6 53.7 L47.6 54.3 Z M61.1 51.7 L56.4 53.7 L60.4 54.3 Z" fill="#fff3c4"/>
<path d="M46 73 C43 84 41 100 40 128 M62 73 C65 84 67 100 68 128 M33 73 C29 84 27 100 26 128 M75 73 C79 84 81 100 82 128" fill="none" stroke="#5a2a33" stroke-width="1.3" stroke-linecap="round"/><path d="M49 73 L54 78 L59 73" fill="none" stroke="url(#gold)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
const mono = `<path fill-rule="evenodd" d="${cloakPath} ${face}" fill="#fff"/><path d="M46.4 51 L52 53.8 L47.2 54.8 Z M61.6 51 L56 53.8 L60.8 54.8 Z" fill="#fff"/>`;
const svg = (vb, body, w) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${w}">${defs}${body}</svg>`;
const BG = `<rect x="-20" y="-20" width="148" height="148" fill="url(#bg)"/>`;
const b = await chromium.launch(), p = await b.newPage();
async function out(file, w, vb, body, extra = "") {
  await p.setViewportSize({ width: w, height: w });
  await p.setContent(`<style>*{margin:0}body{background:transparent;overflow:hidden}svg{display:block;${extra}}</style>` + svg(vb, body, w));
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, await p.screenshot({ omitBackground: true }));
}
// adaptive icon: 108dp canvas, the middle 66dp are always visible
await out(join(RES, "mipmap-xxxhdpi/ic_fg.png"), 432, "0 0 108 108", daggers + figure);
await out(join(RES, "mipmap-xxxhdpi/ic_bg.png"), 432, "0 0 108 108", BG);
await out(join(RES, "mipmap-xxxhdpi/ic_mono.png"), 432, "0 0 108 108", mono);
await out(join(RES, "drawable-xxxhdpi/ic_stat.png"), 96, "19 22 70 70", mono);
await out(join(RES, "drawable-xxhdpi/logo.png"), 420, "14 14 80 80", daggers + figure);
// the web page: full squares, the phone rounds the corners itself
for (const [f, w] of [["icon-512.png", 512], ["icon-192.png", 192], ["apple-touch-icon.png", 180]]) await out(join(WEB, f), w, "9 9 90 90", BG + daggers + figure);
await b.close();
