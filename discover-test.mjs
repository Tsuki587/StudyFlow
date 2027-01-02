import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { parseQuestions, inspectImport } from "./question-parser.js";
import { discard, recover, recoverBatch } from "./recovery.js";
import { demoData, makeRun } from "./model.js";

const qs = parseQuestions(
  "单选题\n1. 首题【答案】B\nⒶ甲 Ⓑ乙 Ⓒ丙 Ⓓ丁\n2. 次题（C）\nA.甲 B.乙 C.丙 D.丁\n4. 末题（A）\nA.甲 B.乙 C.丙",
);
assert.equal(qs[0].answer, "B");
assert.deepEqual(qs[0].opts, ["甲", "乙", "丙", "丁"]);
assert.equal(qs[0].text, "首题");
const checks = inspectImport([...qs, qs[0]]);
assert.match(checks[2][1], /跳至.*仅 3 项/);
assert.match(checks[3][1], /重复.*内容相同/);
const db = demoData();
const batch = db.questions.slice(1, 4);
db.runs = [makeRun(db.questions, 0, {})];
const [next, item] = discard(db, batch);
assert.deepEqual(recover(next, item), db);
assert.equal(recover(db, item), null);
const [both, other] = discard(next, [next.questions[0]]);
other.time = item.time + 1;
const [partial, remaining] = recoverBatch(both, [other, item], item.time);
assert.equal(partial.runs.length, 0);
const [complete] = recoverBatch(partial, remaining, other.time);
assert.deepEqual(complete.runs, db.runs);
db.notebooks = [{ id: "x", title: "笔记", overlay: [[1]] }];
const [empty, note] = discard(db, db.notebooks, true);
assert.deepEqual(recover(empty, note), db);
await mkdir("preview", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 850 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(4500);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const shot = async (name) => {
    await page.waitForTimeout(450);
    await page.screenshot({ path: "preview/080-" + name + ".png" });
    assert.equal(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
      0,
      name,
    );
  };
  await page.goto(pathToFileURL(resolve("dist/StudyFlow.html")).href);
  await page.locator(".welcome").waitFor();
  await shot("home");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("phone");
  await click("快速上手");
  await click("浏览题库");
  await shot("library");
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.keyboard.press("Control+k");
  await page.locator("input[type=search]").fill("高等数学");
  await page.locator(".foundList .found").first().waitFor();
  await shot("search");
  await page.locator("dialog[open] [title=关闭]").click();
  const tiles = page.locator(".tileOpen");
  const count = await tiles.count();
  const remove = async () => {
    await page.locator('[aria-label$="的操作"]').first().click();
    await click("管理");
    await click("删除");
    await page.locator(".sfModal").getByText("删除", { exact: true }).click();
    await page.locator(".undoChange").waitFor();
  };
  await remove();
  assert.equal(await tiles.count(), count - 1);
  await click("撤销");
  await page.locator(".undoChange").waitFor({ state: "hidden" });
  await tiles.nth(count - 1).waitFor();
  await remove();
  await page.reload();
  await click("我的题库");
  await click("回收站");
  await click("恢复");
  await tiles.nth(count - 1).waitFor();
  assert.deepEqual(errors, []);
  console.log("导入检查、搜索、引导、撤销与重启后恢复通过");
} finally {
  await browser.close();
}
