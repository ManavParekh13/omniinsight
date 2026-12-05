// Captures README screenshots and GIF frames of upload → ask → citation jump.
// Run it against the real stack (real Groq key), so the answers shown are the model's own.
//
// usage: node capture.mjs [baseUrl] [pdfPath] [outDir]
//        python make_gif.py output/media/frames ../docs/demo.gif
import { chromium } from "playwright";
import fs from "node:fs";

const [base = "http://localhost:5173", pdf = "../samples/riverbend-library-2025.pdf", out = "output/media"] =
  process.argv.slice(2);
fs.mkdirSync(`${out}/frames`, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
let frame = 0;
const snap = async (n = 1, gap = 120) => {
  for (let i = 0; i < n; i++) {
    await page.screenshot({ path: `${out}/frames/${String(frame++).padStart(4, "0")}.png` });
    if (gap) await page.waitForTimeout(gap);
  }
};

// Sign-in screen
await page.goto(`${base}/login`);
await page.getByRole("button", { name: "Log in" }).waitFor();
await page.waitForTimeout(800); // fonts
await page.screenshot({ path: `${out}/login.png` });

await page.getByText(/Need an account\? Register/).click();
await page.getByPlaceholder("Name").fill("Demo");
await page.getByPlaceholder("Email").fill(`demo${Date.now()}@example.com`);
await page.getByPlaceholder("Password").fill("password123");
await page.getByRole("button", { name: /Create account/ }).click();
await page.getByText("Your documents").waitFor();
await page.waitForTimeout(500);
await snap(4);

// Upload and watch it process
await page.locator('input[type="file"]').setInputFiles(pdf);
for (let i = 0; i < 60; i++) {
  await snap(1, 150);
  if (await page.getByText("Ready").first().isVisible()) break;
}
await page.getByText("Ready").first().waitFor({ timeout: 120000 }); // slower on a free-tier host
await snap(5);
await page.screenshot({ path: `${out}/dashboard.png` });

// Open the workspace
await page.getByRole("link", { name: /riverbend-library-2025\.pdf/ }).first().click();
await page.locator(".react-pdf__Page canvas").first().waitFor();
await page.waitForTimeout(600);
await snap(5);

// Ask
const input = page.getByPlaceholder(/Ask a question/);
await input.click();
const q = "How much was spent on book and media acquisitions?";
for (let i = 0; i < q.length; i += 4) {
  await input.fill(q.slice(0, i + 4));
  await snap(1, 40);
}
await page.keyboard.press("Enter");
for (let i = 0; i < 40; i++) {
  await snap(1, 100);
  if (await input.isEnabled()) break;
}
await snap(6);

// Click the inline citation
const chip = page.locator('[data-role="assistant"]').last().getByRole("button", { name: /Jump to page/ }).first();
await chip.hover();
await snap(3);
await chip.click();
await page.waitForTimeout(250);
await snap(14, 100);
await page.screenshot({ path: `${out}/workspace.png` });

// A question the document can't answer (scores below the threshold, so no sources)
await input.fill("What is the capital of France?");
await page.keyboard.press("Enter");
await page.getByPlaceholder(/Ask a question/).and(page.locator(":enabled")).waitFor({ timeout: 60000 });
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/refusal.png` });

console.log(`frames: ${frame}`);
await browser.close();
