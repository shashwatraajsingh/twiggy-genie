const { chromium } = require("playwright-core");
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const a = await b.newPage(),
      g = await b.newPage({ viewport: { width: 390, height: 844 } }),
      base = process.env.BASE_URL || "http://127.0.0.1:3000/";
    const click = (p, name) => p.getByRole("button", { name }).click();
    async function enter(p, url) {
      p.setDefaultTimeout(20000);
      p.on("pageerror", (e) => console.log("error", e.message));
      await p.goto(url);
      await click(p, /Open Genie/);
      await click(p, /^Table$/);
    }
    await enter(a, base);
    await a.locator("select").first().selectOption("R004");
    await click(a, /Create table/);
    let link = await a.getByLabel(/Invitation/).inputValue();
    await enter(g, link);
    await click(g, /Join table/);
    await a.getByText(/Guest 2/).waitFor();
    async function choose(p, item, alt) {
      await p.locator("select").first().selectOption(item);
      await p.locator("summary").click();
      await p.locator('input[value="' + alt + '"]').check();
      await click(p, /Save my choice/);
      await click(p, /Approve /);
    }
    await choose(a, "D0076", "D0087");
    await g.getByText(/₹343 ✓/).waitFor();
    await choose(g, "D0080", "D0093");
    await a.getByText("₹343 ✓").nth(1).waitFor();
    await a.getByLabel(/New group/).fill("600");
    await click(a, /Propose fewest/);
    await click(a, /Approve /);
    await click(a, /Review checkout/);
    await click(a, /Place group order/);
    await g.getByText(/Group order placed/).waitFor();
    console.log(
      "PASS: live browsers group repair and checkout",
      await g.evaluate(() => document.body.scrollWidth),
    );
  } finally {
    await b.close();
  }
})();
