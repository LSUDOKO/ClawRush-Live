// Records a real phone-sized play session on the live site for the demo video.
//   URL=<site> KEY=<funded devnet test key> VIDEO=<dir> node e2e/demo.mjs
// Prints MARK lines (seconds since recording start) so the editor can cut the footage.
import { chromium, devices } from "playwright";
import fs from "fs";
import anchorPkg from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
const URL = process.env.URL, KEY = process.env.KEY, VIDEO = process.env.VIDEO;
const secret = fs.readFileSync(KEY, "utf8").trim();
const t0 = Date.now();
const mark = (m) => console.log("MARK", ((Date.now() - t0) / 1000).toFixed(1), m);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: (process.env.GL || "--use-angle=swiftshader --enable-unsafe-swiftshader").split(" ") });
const ctx = await browser.newContext({ ...devices["iPhone 13"], viewport: { width: 412, height: 915 }, recordVideo: { dir: VIDEO, size: { width: 412, height: 915 } } });
await ctx.addInitScript((sk) => {
  localStorage.setItem("clawrush.burner.v1", sk);
  localStorage.setItem("clawrush.useBurner", "1");
  localStorage.setItem("clawrush.muted", "1");
}, secret);
const page = await ctx.newPage();
process.on("unhandledRejection", async (e) => { console.log("ERR", e.message.split("\n")[0]); await ctx.close(); await browser.close(); process.exit(1); });
const tap = async (loc) => { const b = await loc.boundingBox(); if (b) { await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.waitForTimeout(250); } await loc.click(); };
mark("open");
await page.goto(URL);
await page.getByRole("button", { name: "PLAY NOW" }).waitFor({ timeout: 30000 });
mark("title"); await page.waitForTimeout(3000);
await tap(page.getByRole("button", { name: "PLAY NOW" })); mark("play-now");
await page.getByRole("dialog").waitFor({ timeout: 10000 }).catch(() => {});
await page.waitForTimeout(2500);
await page.getByRole("button", { name: "Skip" }).click().catch(() => {});
await page.getByText(/capsules$/).first().waitFor({ timeout: 30000 });
mark("lobby"); await page.waitForTimeout(3000);
// Pollar: show the Google login button and open its modal
const pol = page.getByRole("button", { name: /Play with Google/ }).first();
if (await pol.count()) {
  await pol.scrollIntoViewIfNeeded(); mark("pollar-button"); await page.waitForTimeout(2500);
  await tap(pol).catch(() => {}); mark("pollar-modal"); await page.waitForTimeout(4000);
  await page.keyboard.press("Escape"); await page.waitForTimeout(800);
  await page.mouse.click(10, 10).catch(() => {});
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(1500);
}
const startBtn = page.getByRole("button", { name: "START SESSION" });
const cashBtn = page.getByRole("button", { name: /Cash out/ });
const insert = page.getByRole("button", { name: "INSERT CREDIT" });
await Promise.race([startBtn.waitFor(), insert.waitFor(), cashBtn.first().waitFor()]).catch(() => {});
if (await page.getByText("WELCOME BACK").isVisible() && !(await startBtn.isVisible()) && !(await insert.isVisible())) {
  await cashBtn.first().click();
  await page.getByText(/Paid to your wallet|No prizes pending/).first().waitFor({ timeout: 120000 });
  await Promise.race([startBtn.waitFor({ timeout: 60000 }), insert.waitFor({ timeout: 60000 })]).catch(() => {});
}
if (await startBtn.isVisible()) {
  const have = Number((await page.getByText(/You have [0-9.]+ dUSDC/).textContent().catch(() => "You have 0 dUSDC")).match(/[0-9.]+/)[0]);
  if (have >= 1 && have < 5) await page.getByRole("button", { name: have >= 3 ? /^3\s*CREDITS/ : /^1\s*CREDITS/ }).click().catch(() => {});
  await tap(startBtn); mark("start-session");
}
await insert.waitFor({ timeout: 120000 });
await page.evaluate(() => window.scrollTo(0, 0));
mark("ready"); await page.waitForTimeout(1500);
await tap(insert); mark("insert-credit");
const dropBtn = page.getByRole("button", { name: "DROP" });
await dropBtn.waitFor({ timeout: 120000 });
await page.getByRole("application").evaluate((el) => el.scrollIntoView({ block: "end" })); await page.evaluate(() => window.scrollBy(0, 40)); await page.waitForTimeout(300);
mark("my-turn");
const idl = JSON.parse(fs.readFileSync("src/lib/idl.json", "utf8"));
const dev = JSON.parse(fs.readFileSync("src/lib/devnet.json", "utf8"));
const coder = new anchorPkg.BorshAccountsCoder(idl);
const er = new Connection("https://devnet-tee.magicblock.app", "confirmed");
const read = async () => { const d = coder.decode("CabinetState", (await er.getAccountInfo(new PublicKey(dev.cabinet))).data); return { ...d, clawX: d.claw_x, clawZ: d.claw_z }; };
const pad = await page.getByRole("application").boundingBox();
const cx = pad.x + pad.width / 2, cy = pad.y + pad.height / 2, R = pad.width / 2 * 0.8;
const ts = Date.now();
let c = await read();
const tgt = c.capsules.filter((k) => k.active && k.kind !== 2).sort((a, b) => Math.hypot(a.x - c.clawX, a.z - c.clawZ) - Math.hypot(b.x - c.clawX, b.z - c.clawZ))[0];
mark("aim");
{
  const dx = tgt.x - c.clawX, dz = tgt.z - c.clawZ, d = Math.hypot(dx, dz);
  if (d >= 15) {
    const n = Math.ceil(d / 80), vx = dx / n / 80, vz = dz / n / 80;
    await page.mouse.move(cx, cy, { steps: 4 }); await page.mouse.down();
    await page.mouse.move(cx + vx * R, cy - vz * R, { steps: 6 });
    await page.waitForTimeout(n * 120 - 50);
    await page.mouse.up();
    await page.waitForTimeout(900);
  }
}
await dropBtn.click(); mark("drop");
const status = page.getByRole("status").filter({ hasText: /won|SLIP|MISS/ });
await status.first().waitFor({ timeout: 60000 });
mark("result " + (await status.first().innerText()).replace(/\s+/g, " ").slice(0, 80));
await page.getByText("Dropping…").waitFor({ state: "hidden", timeout: 60000 }).catch(() => {});
await page.waitForTimeout(3000);
await tap(page.getByRole("button", { name: /Live Proof/ })); mark("proof");
await page.waitForTimeout(5000);
await page.mouse.wheel(0, 500); await page.waitForTimeout(2500);
await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(800);
// Supabase live panel (presence, chat, leaderboard)
const live = page.getByText(/watching|Leaderboard|LEADERBOARD/).first();
if (await live.count()) { await live.scrollIntoViewIfNeeded().catch(() => {}); mark("live-panel"); await page.waitForTimeout(4500); }
await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" })); await page.waitForTimeout(1200);
await tap(cashBtn.first()).catch(() => {}); mark("cash-out");
await page.getByRole("status").filter({ hasText: /Paid to your wallet|No prizes pending/ }).first().waitFor({ timeout: 120000 }).catch(() => {});
mark("paid"); await page.waitForTimeout(4000);
await ctx.close(); await browser.close();
mark("done");
