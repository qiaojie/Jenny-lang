// ============================================================================
// ledger_seq_test —— 孤儿分支分布式台账发号器（tools/ledger_seq.ts）单测
// 用法：node tools/tests/ledger_seq_test.ts
// ============================================================================

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git } from "../preflight.ts";
import {
  LEDGER_SEQ_BRANCH,
  addedLinesText,
  allocLedgerIds,
  applyPlaceholderMap,
  applyPlaceholderMapToAdded,
  findLedgerPlaceholders,
  formatLedgerId,
  initLedgerSeq,
  peekLedgerSeq,
  scanLocalMaxIds,
} from "../ledger_seq.ts";

let pass = 0;
let fail = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    pass++;
    console.log("  ok   ", name);
  } else {
    fail++;
    failures.push(name + (detail ? " :: " + detail : ""));
    console.log("  FAIL ", name, detail ? "\n       " + detail : "");
  }
}

function put(root: string, rel: string, content: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, "utf8");
}

function main(): void {
  const tmp = mkdtempSync(join(tmpdir(), "jenny_ledger_seq_test_"));
  try {
    console.log("\n[1] 纯函数：编号格式化、占位符扫描与替换");
    expect("formatLedgerId：D/T 无连字符，G 带连字符",
      formatLedgerId("D", 272) === "D272" && formatLedgerId("T", 15) === "T15" && formatLedgerId("G", 39) === "G-39");

    const found = findLedgerPlaceholders([
      "| [**D_NEW_2**](#d_new_2) | b |\n| [**D_NEW_1**](#d_new_1) | a |\n### D_NEW_1\n### D_NEW_2\n",
      "报告提及 D_NEW_1、T_NEW_1 和 G_NEW_1（锚点 #g_new_1）",
    ]);
    expect("findLedgerPlaceholders：按数字序去重分组",
      JSON.stringify(found.get("D")) === '["D_NEW_1","D_NEW_2"]' &&
      JSON.stringify(found.get("T")) === '["T_NEW_1"]' &&
      JSON.stringify(found.get("G")) === '["G_NEW_1"]',
      JSON.stringify([...found.entries()]));

    const mapped = applyPlaceholderMap(
      "| [**D_NEW_1**](#d_new_1) | 见 D_NEW_1 与 D_NEW_10 及 G_NEW_1 (#g_new_1) |\n### D_NEW_1\n",
      new Map([["D_NEW_1", "D272"], ["D_NEW_10", "D273"], ["G_NEW_1", "G-39"]]),
    );
    expect("applyPlaceholderMap：精确替换大小写占位符与锚点且不误伤前缀",
      mapped.includes("[**D272**](#d272)") && mapped.includes("D272 与 D273") && mapped.includes("G-39 (#g-39)") && mapped.includes("### D272"),
      mapped);

    // 2026-11-26 a9994a59：台账卷首说明里的 D_NEW_1 / D_NEW_2 字样被当成新登记，白领 D280、D281 并改坏卷首
    const hdrOld = "# 台账\n\n> 验收线填写占位号 `D_NEW_1` / `D_NEW_2`（锚点 `#d_new_1`）\n\n| [**D5**](#d5) | 甲 |\n";
    const hdrNoPh = hdrOld + "| [**D6**](#d6) | 乙 |\n";
    const hdrPh = hdrOld + "| [**D_NEW_1**](#d_new_1) | 丙 |\n";
    expect("只扫新增行：文件原有的占位号字样（卷首说明）不算新登记；新增行里的才算",
      findLedgerPlaceholders([addedLinesText(hdrOld, hdrNoPh)]).size === 0 &&
      JSON.stringify(findLedgerPlaceholders([addedLinesText(hdrOld, hdrPh)]).get("D")) === '["D_NEW_1"]' &&
      JSON.stringify(findLedgerPlaceholders([addedLinesText(null, hdrPh)]).get("D")) === '["D_NEW_1","D_NEW_2"]',
      JSON.stringify([addedLinesText(hdrOld, hdrNoPh), addedLinesText(hdrOld, hdrPh)]));
    const repl = applyPlaceholderMapToAdded(hdrOld, hdrPh, new Map([["D_NEW_1", "D300"]]));
    expect("只在新增行替换：卷首说明原样保留，新增行的占位号与锚点换成正式号",
      repl === hdrOld + "| [**D300**](#d300) | 丙 |\n", repl);

    console.log("\n[2] 本地 bare 远端：孤儿分支初始化、双机并行发号、工作区零污染");
    const bare = join(tmp, "origin.git");
    const m1 = join(tmp, "machine1");
    const m2 = join(tmp, "machine2");
    mkdirSync(bare, { recursive: true });
    git(bare, ["init", "-q", "--bare"]);
    mkdirSync(m1, { recursive: true });
    git(m1, ["init", "-q", "-b", "develop"]);
    git(m1, ["config", "user.name", "t"]);
    git(m1, ["config", "user.email", "t@x.invalid"]);
    git(m1, ["remote", "add", "origin", bare]);
    put(m1, "docs/ledger/compiler.md", "# 台账\n\n## 总览\n\n| ID | 摘要 |\n| :-- | :-- |\n| [**D271**](#d271) | 甲 |\n\n## 临时措施\n\n| **T14** | 临 |\n");
    put(m1, "docs/ledger/spec_gap_ledger.md", "| G-38 | 缺口 |\n");
    git(m1, ["add", "."]);
    git(m1, ["commit", "-q", "-m", "init"]);
    git(m1, ["push", "-q", "-u", "origin", "develop"]);

    const scanned = scanLocalMaxIds(m1);
    expect("scanLocalMaxIds：准确扫描本地 D/T/G 最大号",
      scanned.D === 271 && scanned.T === 14 && scanned.G === 38, JSON.stringify(scanned));

    // 在 m1 上故意留未提交改动，验证 init 与 alloc 完全不触碰工作区和当前分支
    put(m1, "dirty.txt", "keep-me\n");
    const headBefore = git(m1, ["rev-parse", "HEAD"]).out.trim();
    const branchBefore = git(m1, ["branch", "--show-current"]).out.trim();

    const initRes = initLedgerSeq(m1, { remote: "origin" });
    expect("initLedgerSeq：在 origin 建立孤儿分支 meta/ledger-seq 且不切分支",
      initRes.created &&
      initRes.last.D === 271 && initRes.last.T === 14 && initRes.last.G === 38 &&
      git(m1, ["rev-parse", "HEAD"]).out.trim() === headBefore &&
      git(m1, ["branch", "--show-current"]).out.trim() === branchBefore &&
      readFileSync(join(m1, "dirty.txt"), "utf8") === "keep-me\n",
      JSON.stringify(initRes));

    // 确认该分支确实是孤儿分支（根提交无父提交）
    const parents = git(bare, ["rev-list", "--parents", "-n", "1", "refs/heads/" + LEDGER_SEQ_BRANCH]).out.trim().split(" ");
    expect("meta/ledger-seq 确为无父提交的孤儿分支", parents.length === 1, JSON.stringify(parents));

    // 重复 init 幂等拒绝覆盖
    const initAgain = initLedgerSeq(m1, { remote: "origin" });
    expect("initLedgerSeq 重复调用不覆盖既有远端序列", !initAgain.created && initAgain.last.D === 271, JSON.stringify(initAgain));

    // 克隆第二台机器 m2，模拟两台机器并行连续领号
    git(tmp, ["clone", "-q", bare, m2]);
    git(m2, ["config", "user.name", "t2"]);
    git(m2, ["config", "user.email", "t2@x.invalid"]);

    const a1 = allocLedgerIds(m1, { prefix: "D", count: 2, task: "T-20261126-m1" });
    const a2 = allocLedgerIds(m2, { prefix: "D", count: 1, task: "T-20261126-m2" });
    const a3 = allocLedgerIds(m1, { prefix: "G", count: 1, task: "T-20261126-m1" });
    expect("两台机器交替取号全局连续且零撞号（D272, D273 → D274；G-39）",
      JSON.stringify(a1.ids) === '["D272","D273"]' &&
      JSON.stringify(a2.ids) === '["D274"]' &&
      JSON.stringify(a3.ids) === '["G-39"]',
      JSON.stringify({ a1, a2, a3 }));

    // 验证 CAS 抢号冲突重试：在回调钩子里让 m2 抢先推一个新提交，m1 第一次 push 必然被拒并自动重试拿到 D276
    const casRes = allocLedgerIds(m1, {
      prefix: "D",
      count: 1,
      task: "T-20261126-cas-loser",
      beforePushHook: (attempt) => {
        if (attempt === 1) {
          allocLedgerIds(m2, { prefix: "D", count: 1, task: "T-20261126-cas-winner" });
        }
      },
    });
    expect("CAS 并发抢号冲突自动重试：m2 拿走 D275 后，m1 第 2 次重试成功拿走 D276",
      JSON.stringify(casRes.ids) === '["D276"]' && casRes.attempts === 2,
      JSON.stringify(casRes));

    // 验证本地最大号保底：即使有人手工加了 D280 没用脚本，下次 alloc 自动跳到 D281
    put(m1, "docs/ledger/compiler.md", "| [**D280**](#d280) | 手工 |\n");
    const floorRes = allocLedgerIds(m1, { prefix: "D", count: 1, task: "T-20261126-floor" });
    expect("本地保底防护：手工已有 D280 时下次 alloc 自动发 D281 不撞号",
      JSON.stringify(floorRes.ids) === '["D281"]',
      JSON.stringify(floorRes));

    const peek = peekLedgerSeq(m2, { remote: "origin" });
    expect("peekLedgerSeq：只读返回最新 D=281, T=14, G=39 且记录历史",
      peek !== null && peek.last.D === 281 && peek.last.T === 14 && peek.last.G === 39 && peek.allocations.length === 6,
      JSON.stringify(peek));

    expect("全程操作后 m1 工作区与分支毫发无损",
      git(m1, ["rev-parse", "HEAD"]).out.trim() === headBefore &&
      git(m1, ["branch", "--show-current"]).out.trim() === branchBefore &&
      readFileSync(join(m1, "dirty.txt"), "utf8") === "keep-me\n");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\n${fail === 0 ? "全部通过" : "有失败"}：通过 ${pass} 条断言，失败 ${fail} 条`);
  if (fail > 0) {
    for (const f of failures) console.log("  FAIL", f);
    process.exit(1);
  }
}

main();
