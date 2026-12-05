// Browser smoke test against a running stack:
// register → upload → parsing → ready → ask → streamed answer with citations → click a citation →
// viewer jumps → reload stays signed in. Prints PASS/FAIL per step; exits 1 on any failure.
//
// usage: node smoke.mjs [baseUrl] [pdfPath] [shotsDir] [question]
import { chromium } from "playwright";
import fs from "node:fs";

const [
  base = "http://localhost:5173",
  pdf = "../samples/riverbend-library-2025.pdf",
  shots = "output/smoke",
  question = "How much was spent on book and media acquisitions?",
] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });

const results = [];
const step = async (name, fn) => {
  try {
    const detail = await fn();
    results.push(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
    return true;
  } catch (e) {
    results.push(`FAIL  ${name} — ${String(e.message).split("\n")[0]}`);
    return false;
  }
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
const email = `smoke${Date.now()}@test.dev`;

await step("register", async () => {
  await page.goto(`${base}/login`);
  await page.getByText(/Need an account\? Register/).click();
  await page.getByPlaceholder("Name").fill("Smoke Test");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill("password123");
  await page.getByRole("button", { name: /Create account/ }).click();
  await page.getByText("Your documents").waitFor({ timeout: 15000 });
  return email;
});

await step("upload", async () => {
  await page.locator('input[type="file"]').setInputFiles(pdf);
  await page.getByText(/riverbend-library-2025\.pdf/).first().waitFor({ timeout: 20000 });
});

await step("status parsing → ready", async () => {
  await page.getByText("Ready").first().waitFor({ timeout: 120000 });
  await page.screenshot({ path: `${shots}/1-dashboard.png` });
});

await step("open workspace + PDF renders", async () => {
  await page.getByRole("link", { name: /riverbend-library-2025\.pdf/ }).first().click();
  await page.waitForURL(/\/documents\//);
  const ok = page.locator(".react-pdf__Page canvas");
  const bad = page.getByText("Couldn't load this PDF.");
  await Promise.race([ok.first().waitFor({ timeout: 20000 }), bad.waitFor({ timeout: 20000 })]);
  if (await bad.isVisible()) throw new Error("viewer shows \"Couldn't load this PDF.\"");
  const label = page.locator("span.font-mono", { hasText: /Page \d+ of \d+/ });
  await label.waitFor({ timeout: 10000 });
  return await label.textContent();
});

let citedPage = null;
await step("ask → streamed answer with citations", async () => {
  await page.getByPlaceholder(/Ask a question/).fill(question);
  await page.keyboard.press("Enter");
  const chip = page.getByRole("button", { name: /Jump to page/ }).first();
  await chip.waitFor({ timeout: 60000 });
  await page.getByPlaceholder(/Ask a question/).and(page.locator(":enabled")).waitFor({ timeout: 60000 });
  citedPage = Number((await chip.textContent()).match(/\d+/)[0]);
  await page.screenshot({ path: `${shots}/2-answer.png` });
  const answer = await page.locator(".bg-paper").last().textContent();
  return `first chip p.${citedPage}; answer: ${answer.slice(0, 120)}`;
});

await step("click citation → viewer jumps", async () => {
  await page.getByRole("button", { name: /Jump to page/ }).first().click();
  await page.locator("span.font-mono", { hasText: new RegExp(`Page ${citedPage} of \\d+`) }).waitFor({ timeout: 10000 });
  // The rendered page's own text layer must show the cited page's content, not just the label.
  await page.locator(".react-pdf__Page", { hasText: new RegExp(`Page ${citedPage} of`) }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/3-jump.png` });
  return `now on page ${citedPage}`;
});

await step("reload → still signed in, history shown", async () => {
  await page.reload();
  await page.waitForTimeout(3000);
  if (/\/login/.test(page.url())) throw new Error(`redirected to ${page.url()}`);
  const bad = await page.getByText("Couldn't load this PDF.").isVisible();
  if (bad) throw new Error("after reload the PDF fails to load (not signed in)");
  await page.getByRole("button", { name: /Jump to page/ }).first().waitFor({ timeout: 10000 });
  return "history restored";
});

console.log(results.join("\n"));
if (consoleErrors.length) console.log(`console errors (${consoleErrors.length}): ${[...new Set(consoleErrors)].slice(0, 5).join(" | ")}`);
await browser.close();
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
