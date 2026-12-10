# `S2.8` 升格现状盘点与拆单方案（`next/07`、`next/05`、`next/04` 升格现行 + `next/03` 同步主体闭环）

- **状态**：✅ **已验收（`S2.8-0`～`S2.8-4` 与汇合收官单 `S2.8-Z` 全部验收合入）**（2026-12-02 拍板拆单，2026-12-03 完成准备批次 [`B-20261202-s2-8-prep`](../../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 四单 [`S2.8-1`](../../handoff/T-20261202-s2-8-1-audit-next07.md)～[`S2.8-4`](../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md)，2026-12-04 汇合收官批次 [`B-20261202-s2-8-z-closeout`](../../orchestrator/batches/B-20261202-s2-8-z-closeout/plan.md) [`S2.8-Z`](../../handoff/T-20261202-s2-8-z-promotion-closeout.md) 已独立验收合入 `30396c27`［[验收报告](../../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance.md)］，完成 19 项状态翻转与三卷升格现行，后续已承接并重排入正式语言参考 `R10`–`R13`）
- **任务单**：[`T-20261202-s2-8-0-inventory`](../../handoff/T-20261202-s2-8-0-inventory.md)（任务日志：[`T-20261202-s2-8-0-inventory.md`](../../log/tasks/T-20261202-s2-8-0-inventory.md)）
- **所属波次**：[`s2_closure_execution_plan.md`](./s2_closure_execution_plan.md) Wave 3 `S2.8` 第 0 步；硬判据依据 [`next_full_implementation_plan.md`](../next_full_implementation_plan.md) §3.3、§3.4、§4
- **实测基线**：`origin/develop` 提交 **`3ef12c27`**（2026-12-02；工作树干净，不含任何未提交改动）
- **新登记台账**：[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) **`G-49`**、**`G-50`**、**`G-51`**、**`G-52`**（均经 `node tools/ledger_seq.ts alloc G 4 --task T-20261202-s2-8-0-inventory` 领号登记；本单不改任何规范卷、真值源、生成物、编译器、语料或 `formal/`）

---

## 1. 盘点基线、口径与可复现命令总表

本计划所有现状计数均在提交 **`3ef12c27`** 上实测得出；所有未来切片改动量均标为“目标值（待实测）”。

### 1.1 口径说明（两种口径并列报告处）

1. **未决标记（判据 1）**：`compiler/tools/spec_audit.ts` 的 `D5` 正则仅匹配 `/🔬|待拍板|待裁定/`，会漏掉 `next/03` 中的 `【待 dry-run 裁定】` 与 `next/05` 中的 `待用户裁定`（含“用户”二字）。下文同时报告 **① `spec_audit` D5 实测值** 与 **② 人工扩口正则 `/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定|待定/` 实测值**，并逐行归入三类（① 已解决、仅标记/旧措辞未撤；② 语义未决、须用户裁定；③ L2 布局 / 性能数字，入实测档）。
2. **诊断码归属（判据 2）**：按 [`next/08`](../../design/specs/reference/15_diagnostics_registry.md) 的主归属表区分“**本卷主归属码**（含故障名）”与“**跨卷共享/联动码**”。`spec_corpus` 统计直接按 `compiler/tests/spec_corpus/<CODE>/` 下的用例数（单文件与多文件目录均按一条用例计，与 `spec_corpus.ts --strict` 一致）。
3. **35 号公理语料（判据 3）**：按 [`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md) 统计“同步单线程归属条目”与“M6 并发依赖条目（`mode: parse`）”，并单列 §4 `A13-R1`～`A13-R13` 域结束拆除运行期故障注入用例。
4. **示例即规范 `G-05`（判据 4）**：同时统计 ① 该卷内全部 `jenny` / `jenny_decl` 代码块总数；② 混写多条 `✅`/`❌` 或同时含合法与报错分支、无法按块标单一期望码的块数；③ `spec_audit.ts` `D3`（正式示例诊断）与 `D3f`（`fragment` 诊断）明细。

### 1.2 复现命令总表（在仓库根目录执行，基线 `3ef12c27`）

| 编号 | 核对内容 | 复现命令 | `3ef12c27` 实测结果摘要 |
| :-: | :--- | :--- | :--- |
| **C1** | `spec_audit` 全量与逐卷 `D1/D3/D3f/D4/D5` | `cd compiler && node tools/spec_audit.ts`（逐卷明细加 `--json`） | exit 0；全库 `D1=22, D2=0, D3=21, D3f=34, D4=68, D5=75`（合计 220）；目标四卷见 §2.6 |
| **C2** | `spec_corpus --strict` 全量覆盖与状态 | `cd compiler && node tools/spec_corpus.ts --strict` | exit 0；**128 / 128 码覆盖**；共 **2795** 条：`run` **2773/2773** 通过、`gap` **18**、`known` **4**（目标四卷全部归属码 `gap=0, known=0`） |
| **C3** | 35 号 K0 公理语料 | `cd compiler && node tools/k0_axiom_examples.ts` | exit 0；共 **74** 条：`run` **45/45** 通过、`gap` **3**（`A2-P3`/`A4-P3`/`A4-N4`，均为非目标卷核心条目）、`parse` **26/26**（全部为 M6 并发；M5 14/14 全 `run`） |
| **C4** | 逐卷扩口未决标记扫描 | `node -e 'const fs=require("fs");for(const p of ["docs/design/specs/next/07_stack_dynamic_alloc.md","docs/design/specs/next/05_handle_and_runtime_borrow.md","docs/design/specs/next/04_arena.md","docs/design/specs/next/03_gc_and_managed_heap.md"]){const ls=fs.readFileSync(p,"utf8").split("\n");let d5=0,b=0;ls.forEach(l=>{if(/🔬\|待拍板\|待裁定/.test(l))d5++;if(/🔬\|待拍板\|待裁定\|待\s*dry-run\|待用户裁定\|待定/.test(l))b++;});console.log(p,{d5,broad:b});}'` | `next/07`: `d5=5, broad=6`；`next/05`: `d5=7, broad=8`；`next/04`: `d5=12, broad=12`；`next/03`: `d5=0, broad=6` |
| **C5** | 逐码 `spec_corpus` 正反例与 `exec: skip` 统计 | `node -e 'const fs=require("fs"),path=require("path");for(const c of ["E0309","E0310","W0303","E0227","E0326","E0335","W0201","E0301","E0322","E0323","E0324","E0325","E0327","E0328","E0329","E0331","W0306","W0307","E0208","E0213","E0215","E0353","E0520","E0713","W0308"]){const d=path.join("compiler/tests/spec_corpus",c);let P=0,N=0,g=0,k=0,ps=0,ns=0,pd=0;for(const e of fs.readdirSync(d,{withFileTypes:true}).filter(x=>!x.name.startsWith("."))){let t="";const isP=/-P\d+\|^P\d+/.test(e.name);if(e.isDirectory()){for(const s of fs.readdirSync(path.join(d,e.name)))if(/\.(jn\|jni\|toml)$/.test(s))t+="\n"+fs.readFileSync(path.join(d,e.name,s),"utf8");}else if(/\.(jn\|jni)$/.test(e.name))t=fs.readFileSync(path.join(d,e.name),"utf8");else continue;isP?P++:N++;if(/^\/\/\s*mode:\s*gap\b/m.test(t))g++;if(/^\/\/\s*mode:\s*known\b/m.test(t))k++;if(/^\/\/\s*exec:\s*skip\b/m.test(t))isP?ps++:ns++;if(/^\/\/\s*exec:\s*driver\b/m.test(t)&&isP)pd++;}console.log(c,{total:P+N,P,N,run:P+N-g-k,gap:g,known:k,P_skip:ps,N_skip:ns,P_driver:pd});}'` | 与 §2.1–§2.4 逐码表完全一致 |
| **C6** | `E0109` 门禁活跃规则与 5 组同步构造实测 | `node -e 'Promise.all([import("./compiler/src/frontend/lexer.ts"),import("./compiler/src/frontend/rd_parser.ts"),import("./compiler/src/sema/check.ts")]).then(([{lex},{parseTokens},{checkModule}])=>{const samples={stack:"fn f(n: isize) -> isize { val b: []u8 = new stack [n]u8 { fill: 0 }; return b.len(); }",handle:"struct S { x: i64 }\nfn rd(g: borrow S) -> i64 { return g.x; }\nfn f() -> i64 ! HandleError { val h: handle(own) S = new handle S { x: 1 }; val w: handle S = h.weak(); w.get_mut()?.x = 2; val g: borrow S = h.get()?; return rd(g); }",rcheck:"struct Box { s: S }\nstruct S { x: i64 }\nfn rd(g: borrow S) -> i64 { return g.x; }\nfn f() -> i64 { val b: Box = Box { s: S { x: 1 } }; var r: i64 = 0; rcheck(b) { r = rd(b.s); } return r; }",arena:"struct N { x: i64 }\n@safe(\"demo\") fn f() -> i64 ! ArenaError { var a: BumpArena = BumpArena.new(64); val p: arena(mut) N = new arena(a) N { x: 1 }; val s: arena str = a.alloc_str(\"hi\"); val sl: arena(mut) []i64 = a.alloc_slice_fill(2, 0); val g: N = p.get()?; return p.x + g.x + sl[0]; }",gc:"struct N { x: i64 }\ntrait T { fn v(self) -> i64; }\nimpl T for N { fn v(self) -> i64 { return self.x; } }\nfn f() -> i64 {\n  val g: gc N = new gc N { x: 1 };\n  val g2: gc? N = g;\n  val w: gc(weak) N = g.weak();\n  val d: gc dyn T = g;\n  val cl: gc fn() -> i64 = new gc fn[copy g]() -> i64 { return g.x; };\n  var r: i64 = 0;\n  if g2 != null { r = g2.x; }\n  val u: gc? N = w.upgrade();\n  return r + d.v() + cl();\n}"};for(const[k,src] of Object.entries(samples)){const fn="probe_"+k+".jn";const {tokens}=lex(src,fn);const p=parseTokens(tokens,fn,src);const ds=[...p.diagnostics,...checkModule(p.file,[])];console.log(k,{e109:ds.filter(d=>d.code==="E0109_FEATURE_GATED").length,total_diags:ds.length});}});'` | 5 组全部 **`e109=0, total_diags=0`** |
| **C7** | 绕检运行期后果验证检索 | `grep -rnE "NV-\|ANV-\|E0310\|E0335\|E0208\|E0213\|E0215\|--unchecked" compiler/tests/ --exclude-dir=spec_corpus` | `next/05` 含 `NV-1`～`NV-11`、`next/04` 含 `ANV-1`～`ANV-10`；`E0310`/`E0335`/`E0208`/`E0213`/`E0215` 未发现独立绕检用例 |

---

## 2. 五条硬判据逐卷盘点与跨卷一致性

### 2.0 成熟化阶段“独立验收未通过”历史溯源（三卷与 `next/03` 共用背景）

[`vnext_domain_maturation_plan.md`](../vnext_domain_maturation_plan.md) §8 仍写“阶段 1、2b、3 主体工作完成，独立验收未通过”，原因是 2026-10-26 独立评审（[`2026-10-25_vnext_maturation_stage_report.independent_review.md`](../../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md)）检出 5 🔴（`IR-B1`–`IR-B5`）、10 🟠（`IR-M1`–`IR-M10`）、6 🟡（`IR-N1`–`IR-N6`）并要求转入全量纸面推演。

经核对 [`defect_ledger.md`](../../design/specs/tests/defect_ledger.md) §A.19–§A.28 与后续收口报告（[28 号](../../design/specs/tests/28_full_dry_run_summary.md)、[30 号](../../design/specs/tests/30_fix_landing_redry.md)、[31 号](../../design/specs/tests/31_reverify_consolidation.md)、[32 号](../../design/specs/tests/32_axiom_round1_consolidation.md)、[34 号](../../design/specs/tests/34_k0v4_rev1_directed_reverify.md)、[36–37 号](../../design/specs/tests/36_handle_own_weak_split_dry_run.md)、[39 号](../../design/specs/tests/39_arena_alias_write_rederivation.md)）：

- **全部 5 🔴（`IR-B1`–`IR-B5`）、9/10 🟠、全部 6 🟡 均已在台账标为 `已修`**；唯一状态为 `部分` 的 `IR-M5`（`type_id` 唯一性）在静态整程序范围已于 `next/05 §2.1.1` 关闭，跨动态库共享显式留阶段 4（`next/06 §B.5`）。
- 随后的 W1–W8 全量推演（20–29 号）、根因分批修复（30 号）、多线复审与 K0 公理化（31–34 号）、B0–B7 规范落地及 `S2.1`–`S2.7` 编译器实现与独立验收均已完成；仅 `vnext_domain_maturation_plan.md` §8、各卷卷首（“全卷草案 / MVP 准出前编译器不实现 / 独立评审重开”）、[`docs/design/specs/README.md`](../../design/specs/README.md) §2 状态栏，以及 `defect_ledger.md` 若干早期历史格（§A.4 `03/F-6`–`F-9`、§C.1 `#6`、§D `RISK-1`）未同步翻新。

---

### 2.1 `next/07`（[`07_stack_dynamic_alloc.md`](../../design/specs/reference/10_stack_dynamic_alloc.md)，栈动态分配）盘点表

| 硬判据 | 现状实测（基线 `3ef12c27`） | 缺口明细与了结动作 |
| :--- | :--- | :--- |
| **1. 未决与全卷复审** | `spec_audit` **D5 = 5**（L6, L12, L85, L127, L131）；扩口扫描 **6 行**（另含 L99 `待 dry-run 对抗核验`）；L2 性能项 **2 行**（L75, L134）。<br>• **类 ①（已解决、仅标记/旧措辞未撤）：6 处**——L5（“MVP 准出前编译器不实现”，`S2.1` 已落地）、L6（“全卷草案 / API 形态与预算数值 🔬 / 待全量纸面推演”）、L12（删线但留 `🔬`）、L85（§3.2 历史段保留 `🔬（附录第 4 条）` 且仍写“允许 `NeedsDrop` 元素类型，机制待定”，与 §1.2 `E0310` 冲突，31 号 `C-88` 已点名）、L99（§5 验证状态仍写“跨 `.await` 待 dry-run”，与 L12/§5.1 L114“已由 08 号推演核验”矛盾）、L127/L131（附录 5 条全关仍标 `待拍板清单（🔬 汇总）`）。<br>• **类 ②（语义未决、须用户裁定）：0 条**（同步域无未决；但须在 §4 **`Q6`** 确认跨 `.await` §3.1 #4 / §5.1 与 35 号 `A7-N4` 随 M6 生效的升格门槛口径）。<br>• **类 ③（L2 布局 / 性能，入实测档）：2 处**——L75（“目标值：3 条指令，待实测”）、L134 附录 #2（帧栈虚拟预留/页提交/单次分配上限）。<br>• **成熟化了结**：阶段 2b（`IR-B4` / `IR-M9` 等均已关闭，08 号推演 + W1/W2 + `S2.1` 已验收），仅待清掉卷首旧注记与更新 `vnext_domain_maturation_plan.md` §8。 | **缺口**：6 处类 ① 陈旧标记与 L85 残留旧表述（`NeedsDrop` 机制待定）须清理；1 项门槛口径（`Q6`）待确认。 |
| **2. 诊断码正反例** | **主归属非退役码（3 编译码 + 1 共享故障）**：<br>• `E0309`（现行）：`total=3 (P=2, N=1), run=3, gap=0, known=0, P_skip=0`（语法/形态规则）<br>• `E0310`（现行）：`total=2 (P=1, N=1), run=2, gap=0, known=0, P_skip=0`（**安全类**：禁非平凡 / 视图元素，防未析构泄漏 / 悬垂）<br>• `W0303`（现行）：`total=3 (P=1, N=2), run=3, gap=0, known=0, P_skip=0`（循环内栈分配告警）<br>• 故障 `BAD_LENGTH`（现行，共享，`G-37` 统一）：`exec_tests.ts:974`、`jrt_tests.ts:502` 已实测；帧/循环恢复 `STALE_REF`/`UAF` 已在 `exec_tests.ts:991`、`jrt_tests.ts:518` 实测。<br>**联动码**：`E0203`/`E0207`/`E0221`/`E0345` 在 `spec_corpus` 全 `run`。 | **`spec_corpus` 缺口 = 0**。<br>**绕检验证缺口 = 1**：`E0310`（`new stack [n]String { fill: s }` / `new stack [n]str { fill: v }`）未发现独立绕检运行期后果验证用例（对比定长数组 `D124` 已在 `exec_tests.ts:1520` 覆盖）；须在 `S2.8` 补齐 `E0310` 绕检测试（核实绕检后 `jrt` 触发 `LEAK`/`DOUBLE_DROP`/`UAF` 或按需补强 `jrt` 守卫）。 |
| **3. 35 号公理语料** | • 归属本卷条目：**1 条**——`A7-N4`（`mode: parse`, `expect: E0203`，`new stack` 切片跨 `.await` 存活，依赖 M6 `async fn`，当前 `E0109` 门禁内）。<br>• 同步单线程场景（`new stack` 帧逃逸 `Origin={LocalFrame}`、`BAD_LENGTH`）已在 `spec_corpus`（`E0309`/`E0310`/`W0303`）与 `exec_tests.ts:953–1025` 覆盖，但 35 号公理表本身无独立同步 `new stack` 条目。 | **同步缺口 = 0**（M6 延迟 = 1：`A7-N4`）。建议在 `S2.8` `next/07` 单顺手核对是否向 35 号补 1 条同步 `new stack` `A6` 逃逸示例（不阻塞，见 `Q6`）。 |
| **4. 示例即规范（`G-05`）** | • 全卷 `jenny` 代码块：**1 块**（L39–L46，`jenny fragment`）。<br>• 混写多条 `✅`/`❌` 块数：**0 块**。<br>• `spec_audit` 现状：**D3 = 0**，**D3f = 1**（L40 段#0，干净解析但报 5 条 `E0347`，因缺 `Request`/`Response`/`ProcessError`/`fill_scratch`/`build_response` 桩声明）。 | 补最小桩声明并升格为独立可检 `jenny` 块，即可令 `next/07` 达到 **`D3 = 0, D3f = 0`**。 |
| **5. 独立复验门禁** | 已有：`regress.ts`（含 `E14`–`E16`、`E18`/`E20`/`E23`/`E24`/`E27`–`E29`/`E34`）、`--full --with-cli`、`--catalog`、多随机种子 `fuzz.ts`。 | 需新增：① `E0310` 绕检运行期用例；② `S2.8` 升格独立验收留出探针（覆盖动态栈分配与 `D335`/`D337` 可变切片边界的交互，见 `Q9`）；③ 正式升格验收报告。 |

---

### 2.2 `next/05`（[`05_handle_and_runtime_borrow.md`](../../design/specs/reference/12_handle_and_runtime_borrow.md)，Handle 与运行期借用）盘点表

| 硬判据 | 现状实测（基线 `3ef12c27`） | 缺口明细与了结动作 |
| :--- | :--- | :--- |
| **1. 未决与全卷复审** | `spec_audit` **D5 = 7**（L5, L9, L12, L16, L52, L549, L599），**D1 = 2**（L342 `core/02 §3.1.5`、L375 `core/02 §3.1.6` 深层列表项引用）；扩口扫描 **8 行**（另含 L402 `待用户裁定`）；L2 性能项 **5 行**（L284, L538, L542, L543, L545）。<br>• **类 ①（已解决、仅标记/旧措辞未撤）：10 处**——L4–L5（“MVP 准出前不实现 / 全卷草案 / 独立评审重开”）、L9（仍写 `core/00 附录 B 第 4/8 条待拍板`）、L12（删线但留 `🔬`）、L18（“本次只改规范，不放开门禁”）、L52（小节标题仍叫 `0.2 待拍板裁定`）、L393（仍写“逃逸警告码编号随规范修订定”，已分配 `W0201`）、L399（仍写 `RcheckStmt deferred`，`S2.2-2` 已放开）、L420（`@safe` 消警清单仍含已随 `P-35` 退役的 `W0204`，且写“语句级随 S2.3 放开”）、L549（附录 A 标题仍含“原待拍板清单”触发 D5）、L599（仍写“04 推演全部建议待拍板”）。<br>• **类 ②（语义未决 / 承诺未落地，须用户裁定）：4 项（已登记 `G-49`、`G-50`、`G-51`）**——<br>  1) **L16 & L401–L402（`G-49` / `Q1`）**：`rcheck(x) { ... }` 内“对清单对象的只读方法调用”如何产出 `borrow T` guard 规范未写、检查器落 `E0345`，明文标“待用户裁定”；<br>  2) **L16 → `core/02 §3.5` L297（`G-50` / `Q2`）**：`PlaceCall` 非白名单内建方法（`weak`/`is_borrowed`）或非句柄/非 Arena 接收者作左值前缀无规范诊断码，现行检查器失败关闭报 `E0348`，明文标“待用户裁定”；<br>  3) **§4.1 L344（`G-51` / `Q3`）**：只读借入写 guard（`g: borrow(mut) T`）从未写入给出警告，“警告码随 vNext 警告码族编号定”，未登记 `next/08`、未实现；<br>  4) **§5.2 L421（`G-51` / `Q4`）**：“另设禁 fallback 标注供性能关键区强制静态”，未登记 `next/09`、无设计。<br>  （另 §2.1.1 `IR-M5` 跨动态库 `type_id` 共享已明文划归阶段 4 `next/06 §B.5`，属已定义边界。）<br>• **类 ③（L2 布局 / 性能，入实测档）：3 处**——§3.1/§4.3 guard 布局（附录 A-8）、L284 借用计数开销、§9（L538–L545 O(1) / 间接访问目标值）。<br>• **成熟化了结**：阶段 3 全部 🔴/🟡 与 9/10 🟠 已修（`IR-M5` 静态域已关），04 号/W2/W6/W7（`RISK-1`）/K0 公理化及 `S2.2-1`/`S2.2-2`/`S2.2-3` 已独立验收；仅待清理本卷与 `defect_ledger.md` §D `RISK-1` 滞后标记。 | **缺口**：**4 项类 ② 语义/条文待用户裁定（`Q1`–`Q4`）**；10 处类 ① 陈旧标记；2 处 D1 深层列表项引用可顺手改为父节表述。 |
| **2. 诊断码正反例** | **主归属非退役码（5 编译码 + 4 故障，按 `next/08`）**：<br>• `E0227`（vnext）：`total=49 (P=5[1 driver], N=44), run=49, gap=0, known=0, P_skip=0`。**绕检验证**：✅ `NV-3`/`NV-4`/`D140`（`exec_tests.ts:1629, 1685` → `FENCE_ESCAPE`）。<br>• `E0326`（vnext）：`total=6 (P=2, N=4), run=6, gap=0, known=0, P_skip=0`。**绕检验证**：✅ `NV-9`（`exec_tests.ts:1638` → `illtyped` FC-9）。<br>• `E0335`（vnext，与 `next/02`/`next/01` 共享）：`total=39 (P=3, N=36), run=39, gap=0, known=0, P_skip=0, N_skip=3`。**绕检验证**：❌ **未发现**（见右侧缺口）。<br>• `W0201`（vnext）：`total=17 (P=6, N=11), run=17, gap=0, known=0, P_skip=2(W0201-P2.jn, W0201-P3.jn 均含 M6 async/.await), N_skip=1`（告警类，非硬安全拦截）。<br>• `W0308`（vnext，与 `next/03` 共享）：`total=22 (P=6, N=16), run=22, gap=0, known=0, P_skip=0`（跨域环告警，运行期已测于 `exec_tests.ts:9036`）。<br>• **故障（4 项，全覆盖）**：`RUNTIME_BORROW_VIOLATION`（vnext 共享，`exec_tests.ts:1615, 1643, 1760`、`jrt_tests.ts:1108`）、`HANDLE_POOL_DESTROYING`（vnext，`jrt_tests.ts:1382`）、`HANDLE_DESTROY_WITH_LIVE_GUARD`（vnext，`exec_tests.ts:1385`、`jrt_tests.ts:1373`）、`BORROW_COUNT_OVERFLOW`（vnext 共享，`jrt_tests.ts:989, 1233`）。<br>**联动码**：`E0301`（现行，定于 `next/00`）：`total=6 (P=2, N=4), run=6, P_skip=0`；`E0202`/`E0106`/`E0211` 句柄侧绕检验证：`NV-1`/`NV-2`/`NV-5`–`NV-8`/`NV-10a`/`NV-10b`/`NV-11`（`exec_tests.ts:1396–1465, 1615–1646`）全部实测。 | **`spec_corpus` 缺口 = 0**（2 条 `W0201-P2/P3` 的 `exec: skip` 为 M6 `async/.await` 合法豁免）。<br>**绕检验证缺口 = 1**：安全类码 `E0335`（`TreeOnly` 的 `borrow T` guard 存入 `handle(own)` / `gc` 载荷）未发现独立绕检运行期后果测试；须在 `S2.8` 补齐（确认绕检后在主柄/宿主销毁期触发 `HANDLE_DESTROY_WITH_LIVE_GUARD` / `FENCE_ESCAPE` / `UAF`）。<br>**状态翻转注意**：升格时 `E0227`/`E0326`/`W0201` 及句柄独有故障转“现行”，共享码（`E0335`/`W0308`/`RUNTIME_BORROW_VIOLATION`/`BORROW_COUNT_OVERFLOW`）翻转口径见 **`Q7`**。 |
| **3. 35 号公理语料** | • **同步条目（6/6 全 `run` 通过，含 1 条共享）**：`A9-P1`（`rt=A9-P1`）、`A10-P1`（`rt=A10-P1`）、`A10-N2`（`E0227,W0307`）、`A11-N2`（`HandleError.Invalid`, `rt=A11-N2`）、`A15-P1`（`rt=A15-P1`），以及与 `next/03` 共享的 `A10-N1`（`E0335`）。<br>• **域结束拆除 `A13-R` 句柄项**：`A13-R2`、`A13-R7`、`A13-R11`（及共享 `A13-R6`）全部已在 `E18`/`E20` 实跑通过；`A13-R8`（`@tls` 钩子调句柄）属 M6。<br>• **M6 并发条目（1 条 `parse`）**：`A14-N1`（`E0704`，`borrow Session` 进 `fiber.scope.spawn_parallel`）。 | **同步缺口 = 0**（M6 延迟 = 2：`A14-N1`、`A13-R8`）。 |
| **4. 示例即规范（`G-05`）** | • 全卷 `jenny` 代码块：**8 块**（段#0–#7：6 `jenny fragment` + 2 正式 `jenny`；段#0 L128 已 0 诊断）。<br>• **混写多条正反例、须拆分的块数 = 3 块**：<br>  1) **段#3（L319–L332，`jenny fragment`）**：单块内混写 3 条 `E0202` 反例 + 1 条合法正例，且顶层写 `val` 语句致 **7 条解析错误**（D3f）；<br>  2) **段#6（L424–L433，`jenny`）**：单块内混写合法函数 `checkout_ok` 与反例 `@safe fn checkout_bad`（`❌ E0112`），且解析期 `@safe` 缺参短接语义检查（**D3 = 1**）；<br>  3) **段#7（L523–L534，`jenny`）**：单块内混写两条不同反例（`❌ 反例 1` `async fn leak` 含 M6 `E0109`+`W0201`；`❌ 反例 2` `static SESSION: handle Session = null` `E0704`，**D3 = 1**，报 10 条语义诊断）。<br>• **`spec_audit` 现状**：**D3 = 2**（段#6、段#7），**D3f = 5**（段#1 L157 `E0347`×1；段#2 L247 签名字面伪代码致 2 条解析错；段#3 L319 解析错 7；段#4 L361 `E0347`×6；段#5 L406 `E0347`×3）。 | 拆分 3 处混写块并标注期望码（依赖 `spec_audit.ts` 支持 `expect=` 断言，见 **`Q8`**）；段#2 伪签名块改为 `text` 或合法 `.jni`；段#1/#4/#5 补最小桩声明；段#7 `async` 反例标记为 M6/隔离，`static` 反例独立断言 `E0704`。完成后 **`D3 = 0, D3f = 0`**。 |
| **5. 独立复验门禁** | 已有：`regress.ts`（含 `E18`/`E20` 句柄 100% 故障矩阵 + `NV-1`–`NV-11` + `E14`–`E16` + `E24` fuzz + `E27`–`E29`）、`--full --with-cli`、`--catalog`。 | 需新增：① `spec_audit.ts` `expect=` 支持（见 `Q8`）；② `E0335` 绕检运行期用例；③ 若 `Q1`/`Q2`/`Q3` 任一项选择改检查器，则配套新增语料与单测；④ `S2.8` 独立验收留出探针与升格报告。 |

---

### 2.3 `next/04`（[`04_arena.md`](../../design/specs/reference/11_arena_domain.md)，Arena）盘点表

| 硬判据 | 现状实测（基线 `3ef12c27`） | 缺口明细与了结动作 |
| :--- | :--- | :--- |
| **1. 未决与全卷复审** | `spec_audit` **D5 = 12**（L18, L52, L117, L306, L672, L684, L691, L704, L706, L724, L727, L784）；扩口扫描 **12 行**；L2 性能项另含 4 行（L292 等）。<br>• **类 ①（已解决、仅标记/旧措辞未撤，含实质陈旧条文）：15 处**——<br>  - 卷首与历史标记：L4（`P-35 第 1 步后半留 S2.3-1d`，已落地）、L9–L10（“MVP 准出前不实现 / 全卷草案 / 独立评审重开”）、L18（删线仍留 `🔬`）、L52（第 12 条历史正文留 `🔬 粒度待拍板`）、L117（删线仍留 `🔬`）、L306（§4 验证状态留 `🔬`）、L684/L691/L704/L706/L724/L727/L784（附录标题与已关历史行仍含 `🔬`/`待拍板`）。<br>  - **实质陈旧条文（必须修正，已登记 `G-36` / `G-52`）**：<br>    1) **§1.1 L163 & L168**：仍写“指针逃逸出当前函数须 `@safe` 申明（§4.7）/ 向上返回按 §4.7 走 `@safe` 协议”——`P-35`（`S2.3-1d`）已退役 `W0204` 并取消逃逸 `@safe` 申明；且 L190/L540/L582 三个示例因此触发 **`W0307_UNUSED_SAFE_ATTR`**！<br>    2) **§4.2 L390**：仍写“从非平凡 arena 对象派生的借用”——`P-07 §3.3.3` 已裁撤全部非平凡 arena 对象；<br>    3) **§6.3 L526**：仍写“arena 内只有冻结的只读 `Vec`，§8.2”——与 §8.2（已废止）及 §6.2（`Vec<U>` ❌ `E0327`）**直接矛盾**；<br>    4) **§6.6 L568（已登记 `G-36`）**：仍写 `s[i]` / `for x in s` “须满足 §4.1 免检条件，否则 `E0329`”（`P-35` Q3 已取消 L0 前端免检）。<br>• **类 ②（本卷语义未决）：0 条**（同步域全部已拍板；附录 B #3 跨域迁移归阶段 4 `next/06`，§7 `P-21 丙` 跨线程 `Send` 留 `S3.x` / v0.4）。*注：跨卷 `next/00 §6.1` L432 `arena fn 🔬` 矛盾归入 §2.5 与 `Q5`。*<br>• **类 ③（L2 布局 / 性能，入实测档）：4 处**——L292（销毁成本与对象数无关）、L672（`🔬 消除率待实测`）、附录 B #5（消除率门禁指标；其中 (b) 品牌标注校验已随 `P-35` 过时，后端消除无误性已由 `E41` `arena_elide_diff.ts` 覆验）、附录 B #9（块增长策略）与 #22（AST 复制成本实测）。<br>• **成熟化了结**：阶段 2b 全部 🔴/🟠/🟡 已关，W1–W8 / `P-20`（36–37 号）/ `P-07 §3.3`（39 号）/ `P-35` 与 `S2.3-0`–`S2.3-3` 已独立验收；仅待清理本卷陈旧条文与 `vnext_domain_maturation_plan.md` §8。 | **缺口**：15 处类 ① 标记与实质陈旧条文（含 `G-36` 与 `G-52` 本卷项）须清理；0 项本卷语义未决。 |
| **2. 诊断码正反例** | **主归属非退役码（9 编译码 + 4 故障，按 `next/08`）**：<br>• `E0322`（vnext）：`total=11 (P=5, N=6), run=11, gap=0, known=0, P_skip=0`。绕检：✅ `ANV-1`（`exec_tests.ts:3170` → `ArenaError.Invalid` / `ARENA_STALE_ACCESS`）。<br>• `E0323`（vnext）：`total=2 (P=1, N=1), run=2, gap=0, known=0, P_skip=0`（类型形态限制 `arena(mut) str`）。<br>• `E0324`（vnext）：`total=15 (P=1, N=14), run=15, gap=0, known=0, P_skip=0`。绕检：✅ `ANV-4`（`exec_tests.ts:3241` → `RUNTIME_BORROW_VIOLATION`）。<br>• `E0325`（vnext）：`total=7 (P=3, N=4), run=7, gap=0, known=0, P_skip=0`。绕检：✅ `ANV-10`（`exec_tests.ts:3348` → `RUNTIME_BORROW_VIOLATION`）。<br>• `E0327`（vnext）：`total=9 (P=1, N=8), run=9, gap=0, known=0, P_skip=0`。绕检：✅ `ANV-9`（`exec_tests.ts:3333` → `LEAK`）。<br>• `E0328`（vnext）：`total=4 (P=1, N=3), run=4, gap=0, known=0, P_skip=0`。绕检：✅ `ANV-2`（`exec_tests.ts:3193` → `UAF`）。<br>• `E0329`（vnext）：`total=14 (P=5, N=9), run=14, gap=0, known=0, P_skip=1(E0329-P5 纯 .jni 声明无可执行体)`。绕检：✅ `ANV-7`（`exec_tests.ts:3298` → `ARENA_STALE_ACCESS`）。<br>• `E0331`（vnext）：`total=3 (P=1, N=2), run=3, gap=0, known=0, P_skip=0`（冗余标注语法）。<br>• `W0306`（vnext）：`total=5 (P=1, N=4), run=5, gap=0, known=0, P_skip=0`（窄化告警）。<br>• **故障（4 项，全覆盖）**：`ARENA_STALE_ACCESS`（现行，`exec_tests.ts:2662, 2884, 3036, 3190, 3311`）、`RUNTIME_BORROW_VIOLATION`（vnext 共享，`exec_tests.ts:3262, 3366`、`jrt_tests.ts:1691`）、`BORROW_COUNT_OVERFLOW`（vnext 共享，`jrt_tests.ts:1881`）、`BAD_LENGTH`（现行共享，`exec_tests.ts:2699`、`jrt_tests.ts:1908`）。<br>**联动码**：`W0307`（现行，`total=5 (P=2, N=3), run=5, P_skip=0`）；`ANV-3`（`E0345`）、`ANV-5`（`E0202`）、`ANV-6`（`E0211`）、`ANV-8`（`E0216`）全部绕检实测。 | **`spec_corpus` 缺口 = 0**（`E0329-P5` 为纯 `.jni` 蓝图用例，`exec: skip` 合理）。<br>**绕检验证缺口 = 0**（全部安全类诊断码已由 `ANV-1`～`ANV-10` 全覆）。<br>**状态翻转注意**：升格时 `E0322`–`E0329`、`E0331`、`W0306` 从 `vnext` 转“现行”。 |
| **3. 35 号公理语料** | • **同步条目（4/4 全 `run` 通过）**：`A11-N1`（`E0322`）、`A11-P1`（`rt=A11-P1`）、`A12-N1`（`E0327`）、`A15-N1`（`E0322`）。<br>• **域结束拆除 `A13-R`**：`A13-R11`（第 6/7 步 arena 表释放）已在 `E18`（`K7-V01/V10/V12/V13`）实跑通过。<br>• **M6 并发条目（2 条 `parse`）**：`A14-N3`、`A14-N4`（`E0704`，`WorkStealing` 下的 `FiberLocal<arena Node>`）。 | **同步缺口 = 0**（M6 延迟 = 2：`A14-N3`/`A14-N4`）。 |
| **4. 示例即规范（`G-05`）** | • 全卷 `jenny` 代码块：**9 块**（段#0–#8：5 `jenny fragment` + 1 `jenny_decl fragment` + 3 正式 `jenny`；段#1 L318 与段#3 L373 已 0 诊断）。<br>• **混写多条正反例块数 = 1 块**（0 块混写 `✅`/`❌` 图标，但 **段#8 L615–L621** `demo_stmt_safe` 在同一函数内混写 `@safe` 消警行与触发 `W0306` 的行）。<br>• **`spec_audit` 现状**：**D3 = 6**（为四卷最高！）、**D3f = 1**（段#5 L459，9 条 `E0347`）——<br>  - 段#0 L190（`fragment` 因含 `W0307` 升格为 D3）：L190 陈旧 `@safe` 报 **`W0307`** + 7 `E0347`；<br>  - 段#2 L332（`fragment` 升格为 D3）：L333 `val n = node.get()?` 缺类型标注报 **`E0311`** + 1 `E0347`；<br>  - 段#4 L444（`jenny`）：单反例 `❌ E0322`，报预期 `E0322` + 2 `E0347`（缺 `struct Node`）；<br>  - 段#6 L535（`jenny`）：L540 陈旧 `@safe` 报 **`W0307`**；<br>  - 段#7 L574（`fragment` 升格为 D3）：L582 陈旧 `@safe` 报 **`W0307`** + L601 `val node = p.get()?` 缺类型标注报 **`E0311`**；<br>  - 段#8 L615（`fragment` 升格为 D3）：L619 报 **`W0306`**。 | 删除 L190/L540/L582 过时 `@safe`；补齐 L333/L601 局部类型标注消去 `E0311`；补齐段#0/#2/#4/#5/#7 最小桩声明；拆分段#8 为“消警正例”与“`W0306` 告警反例”并标注 `expect=W0306`，段#4 标 `expect=E0322`。完成后 **`D3 = 0, D3f = 0`**。 |
| **5. 独立复验门禁** | 已有：`regress.ts`（含 `E18`/`E20` Arena 全矩阵、`ANV-1`–`ANV-10`、`E41` `arena_elide_diff.ts` 无误消除对拍、`E42` `formal_diff`、`E24` fuzz）、`--full --with-cli`、`--catalog`。 | 需新增：① `spec_audit.ts` `expect=` 支持（见 `Q8`）；② `S2.8` 升格留出探针（覆盖 `P-35` 无品牌直访 + `arena []T` + `G-39` 链式 `get_mut()?.m()`）与升格验收报告。 |

---

### 2.4 `next/03`（[`03_gc_and_managed_heap.md`](../../design/specs/reference/13_gc_and_managed_heap.md)，GC 与托管堆）同步主体闭环表

> **定位区分**：按 [`next_full_implementation_plan.md`](../next_full_implementation_plan.md) §3.4 与 [`s2_closure_execution_plan.md`](./s2_closure_execution_plan.md) §6，`next/03` **不在 `S2.8` 升格现行**（完整升格在 `v0.4`，待 M6 异步帧 / `FiberLocal` / `@tls` + C99 后端原形实测完毕）；`S2.8` 要求的是**同步单线程主体闭环**（`S2.4`–`S2.7` + `D332` 已全部合入基线 `3ef12c27`）。

| 闭环维度 | 现状实测（基线 `3ef12c27`） | 缺口明细与 `S2.8` 收口动作 |
| :--- | :--- | :--- |
| **1. 未决标记与卷面滞后** | `spec_audit` **D5 = 0**（因 `D5` 正则漏掉 `【待 dry-run 裁定】`）；扩口扫描 **6 行**（L7, L170, L348, L763, L765, L768）；L2 性能项 **7 行**（L6, L138, L477, L613, L828, L829 等）。<br>• **类 ①（已关闭、仅标记/旧措辞未撤）：6 处**——<br>  1) **`docs/design/specs/README.md` L53**：仍写 `next/03` 为“候选（推演结论‘不通过’，见台账）”且描述仍为废止的“对象头 `root_rc`、写屏障”——**严重滞后**；<br>  2) **`next/03` L170（§3 验证状态）**：仍写影子帧与寄存器分配冲突为 `【待 dry-run 裁定】`（已于 `W2-4` / 附录 B #5 关闭）；<br>  3) **`next/03` L348（§5 验证状态）**：仍写空位编码为 `【待 dry-run 裁定】`（已于 `Q5` / 附录 B #9 关闭）；<br>  4) **附录 B #13（L782，`E0215` 只读放宽）与 #14（L783，`SlotBuf<gc U>` `trace_fn`）**：表格行内缺少“已关闭”标注（L765 导语已注分别由 `K4` 与 §7 规则 5 关闭，31 号 `C-73` 已点名）；<br>  5) **§10 场景 4**：仍写 `转型绑定借用锚定`（`gc dyn` 转型为 retain 而非借用，31 号 `C-89` 已点名）；<br>  6) **`defect_ledger.md` §A.4（`03/F-6`–`F-9`）与 §C.1（`#6`）**：早期历史表仍标未修/部分（实际已在后续路线 D 改写与 `core/00` 附录 B #6 关闭）。<br>• **类 ②（同步单线程语义未决）：0 条**。<br>• **类 ③ / 跨阶段保留**：附录 B #1–#4、#7、#10、#11（L2 实测档 / M6 异步帧，均已标明 `v0.2` 不依赖）。 | 同步主体文书清理集中在上述 6 处滞后文字（不改 `next/03` 成熟度，仍保持“候选（同步单线程主体已完成，完整升格留 v0.4）”）。 |
| **2. 诊断码正反例** | **主归属非退役码（7 编译码 + 4 主归属故障 + 1 联动故障，按 `next/08`）**：<br>• `E0208`（vnext）：`total=14 (P=4, N=10), run=14, gap=0, known=0, P_skip=0, N_skip=3`。<br>• `E0213`（vnext）：`total=11 (P=2, N=9), run=11, gap=0, known=0, P_skip=1(E0213-P1.jn 纯声明无入口), N_skip=3`。<br>• `E0215`（vnext）：`total=22 (P=5, N=17), run=22, gap=0, known=0, P_skip=2(E0215-P3.jn M6 async; E0215-P5.jn 纯 static 声明), N_skip=3`。<br>• `E0353`（vnext）：`total=7 (P=1, N=6), run=7, gap=0, known=0, P_skip=0, N_skip=4`。<br>• `E0520`（vnext）：`total=14 (P=3, N=11), run=14, gap=0, known=0, P_skip=0`。<br>• `E0713`（vnext，与 `next/02` 共享）：`total=15 (P=3, N=12), run=15, gap=0, known=0, P_skip=2(E0713-P1.jn 纯声明; E0713-P2.jn D274 StaticDecl codegen)`。<br>• `W0308`（vnext，与 `next/05` 共享）：`total=22 (P=6, N=16), run=22, gap=0, known=0, P_skip=0`。<br>• **故障（5 项，全部实测）**：`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`、`DOMAIN_SEALED_ACCESS`、`GC_CYCLE_LEAK_DETECTED`（轻级）、`REFCOUNT_OVERFLOW`（`exec_tests.ts`、`jrt_tests.ts`、`S2.7-1`/`S2.7-2`/`D332` 已全覆）。 | **`spec_corpus` 缺口 = 0**。<br>**绕检验证缺口 = 3**：虽然 `KA`/`KB` 撤回变异与 `B1`/`B2`/`B3` 60 条形式化向量已过 `E18`/`E20`/`E42`，但针对静态安全码 **`E0208`**（从 `gc` 移出所有权）、**`E0213`**（含强 `gc` 类型注册析构钩子）、**`E0215`**（从 `gc` 派生栈视图）未发现独立 `--unchecked` 绕检运行期后果验证用例；须在 `S2.8` 补齐 3 条绕检验证用例。 |
| **3. 35 号公理语料** | • **同步条目（4/4 全 `run` 通过）**：`A9-N1`（`E0215`）、`A10-N1`（`E0335`，与 `next/05` 共享）、`A16-P1`（`rt=A16-P1`）、`A16-N1`（`REFCOUNT_OVERFLOW`, `rt=A16-N1`）。<br>• **域结束拆除 `A13-R`**：M5 同步范围 **8/8 全部通过**（`A13-R2, R3, R5, R6, R7, R9, R10, R11`，在 `E18` `K7-V01`–`K7-V16` 与 `E20` 实跑）；余 5 条（`R1, R4, R8, R12, R13`）属 M6。<br>• **M6 并发条目（4 条 `parse`）**：`A9-N4`、`A9-N5`、`A9-P3`、`A14-N2`。 | **同步缺口 = 0**（M6 延迟 = 9：`A9-N4/N5/P3`、`A14-N2` + `A13-R1/R4/R8/R12/R13`）。 |
| **4. 示例即规范（`G-05`）** | • 全卷 `jenny` 代码块：**2 块**（段#0 L411–L425 `jenny` 已 0 诊断；段#1 L544–L563 `jenny fragment` 为顶层 `var __idx` 脱糖伪代码，报 11 条解析错误，**D3f = 1**）。<br>• 混写 `✅`/`❌` 块数：**0 块**；**D3 = 0**。 | 将段#1 脱糖伪代码改为 `text` 块或包入合法函数体，即达到 **`D3 = 0, D3f = 0`**。 |
| **5. 独立复验门禁** | 已有：`S2.6-1`–`S2.6-3`、`S2.7-1`–`S2.7-2`、`D332` 全部已独立验收；`jrt` GC 四项独立真值审计（`gcTruthCheckOnly` + `stress` 0 缺陷）；`E42` 形式化对拍（`B1`/`B2`/`B3` 60 条向量，`formal_lags = 0`）。 | 需新增：① `E0208`/`E0213`/`E0215` 3 条绕检运行期用例；② 多种子 `fuzz --gc-audit=stress` 与 `S2.8-Z` 全量留出探针复验记录。 |

---

### 2.5 跨卷一致性与 `E0109` 门禁实测表

| 核对对象 | 实测现状（基线 `3ef12c27`） | 发现的滞后 / 矛盾与处置建议 |
| :--- | :--- | :--- |
| **`core/00` §4.1 持有矩阵**（[`00_memory_model.md`](../../design/specs/reference/06_memory_model_and_axioms.md) L110–L135） | • 涉及 `arena` / `handle` / `borrow` / `new stack` / `gc` 的全部格均 **0 个 `🔬`**（仅 `raw U` 列保留 `【阶段 4】` 标记）。 | **发现 3 处滞后/矛盾（已登记 `G-52`）**：<br>1) **L115（Arena 对象字段 × `String`/`Vec`）** 仍写 **`Vec` 冻结只读（元素须 `ArenaStorable`）**，与 `next/04 §6.2`/`§8.2` 及 `next/00 §1.7.1` L175（`Vec<U>` ❌ `E0327`，`P-07 §3.3.3` 废止冻结 `Vec`）**直接矛盾**；<br>2) **L113/L114/L117/L119/L127/L128/L131/L133**（长寿宿主 × `arena T` / `arena str`）仍标 `⚠️（长寿宿主逃逸按 next/04 §4.7）`；且 **§1 L22** 与 **§3.2 L92** 仍写“逃逸当前报 `W0204`（`@safe` 消警）”，滞后于 `P-35`（`W0204` 已退役）；<br>3) **§7.2 L182、§12 L503、L580** 仍将已随 `G-04`（2026-11-22）退役的 `E0706` 作为现行诊断码引用。 |
| **`core/00` 附录 B**（8 条未决总表） | • **6/8 条已关闭**：#2（`String` RC）、#3（Arena/`new stack`）、#4（对象元数据）、#6（`03/F-1`–`F-3`）、#7（`02/F-01/F-02`）、#8（Handle）。<br>• **2/8 条属阶段 4（v0.3）**：#1（跨域迁移 → `next/06`）、#5（`raw T` FFI → `next/06`）。 | **与 `S2.8` 目标完全对齐（0 个同步未决项）**；仅可顺手在 #3/#8 备注补齐 `S2.1`–`S2.3`/`P-35` 落地注记。 |
| **`next/00` §1.7.1 组合矩阵**（[`00_syntax_and_control_flow.md`](../../design/specs/reference/02_type_system.md) L165–L192） | • 涉及 `arena` / `handle` / `borrow` / `new stack` / `gc` 的全部格均 **0 个 `🔬`**（仅 `raw` 保留 3 格 `【阶段 4】`），与 `next/04`、`next/05`、`next/03`、`G-45`、`FM01`（`formal_lags = 0`）**100% 一致**。 | **发现 1 处卷内矛盾（已登记 `G-52` / `Q5`）**：同卷 **§6.1 L432** 闭包捕获表仍写 `arena fn（🔬 闭包 × Arena 语义单独立项，命名提案 §4.5）`，与 §1.7.1 L175–L176（`arena × fn = ❌ E0304`，31 号 `C-71` 已点名）矛盾；须经 **`Q5`** 确认后删去。 |
| **`core/05` 存储类卡片**（[`05_storage_classes.md`](../../design/specs/reference/07_storage_classes.md) L152） | • 17 行卡片主体已随 `P-07 §3.3`、`P-21 乙`、`P-35` 更新。 | **发现 1 处滞后（已登记 `G-52`）**：Arena 卡片第 16 行（L152）末尾仍写“`ArenaStorable` 泛型检查是否转为签名标记特征待用户裁定”，该项已于 `P-33 §9` / `S2.3-1a`（2026-11-23）拍板并落地，须同步改为已关闭。 |
| **`E0109` 门禁实测**（`compiler/src/syntax/index.gen.ts` + 命令 `C6`） | • 当前编译器活跃 `E0109` 门禁仅余 **9 条非同步规则**：`yield`、`iter fn`、`async fn`、`.await`、vnext `@` 属性（`@tls`/`@extern`/`@repr` 等）、`delegate`、非法 `new` 头（`weak`/`borrow`/`raw`）、`new shared`、`raw`/`shared` 类型引用。<br>• 命令 `C6` 实测 5 组同步构造（`new stack`；`handle(own)`/`handle`/`borrow`/`PlaceCall`；`rcheck`；`BumpArena`/`arena`/`arena(mut)`/`arena str`/`arena []T`/`@safe`；`gc`/`gc?`/`gc(weak)`/`new gc`/`gc dyn`/`gc fn`/`new gc fn`）：**全部 `e109 = 0, total_diags = 0`**。 | **已全部放开门禁（0 遗留 `E0109`）**。 |

---

### 2.6 四卷关键缺口总览表（实测汇总，基线 `3ef12c27`）

| 卷 | 升格目标 | `spec_audit` D5 / 扩口 | 类 ① 旧标/旧文 | 类 ② 待裁定 | 归属码 `spec_corpus` 缺口 | 绕检验证缺口 | 35 号同步缺口 | `G-05` 混写块 | `spec_audit` D3 / D3f |
| :--- | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **`next/07`** | **升格现行** | 5 / 6 | 6 | **0**（门槛 `Q6`） | 0 | **1**（`E0310`） | 0（M6: 1） | 0 | 0 / 1 |
| **`next/05`** | **升格现行** | 7 / 8 | 10 | **4**（`Q1`–`Q4`） | 0 | **1**（`E0335`） | 0（M6: 2） | **3** | 2 / 5 |
| **`next/04`** | **升格现行** | 12 / 12 | 15（含 `G-36`） | **0**（跨卷 `Q5`） | 0 | 0 | 0（M6: 2） | **1** | **6** / 1 |
| **`next/03`** | **同步闭环**（v0.4 升格） | 0 / 6 | 6（含 README） | **0** | 0 | **3**（`E0208`/`E0213`/`E0215`） | 0（M6: 9） | 0 | 0 / 1 |
| **合计** | 3 卷升格 + 1 卷闭环 | 24 / 32 | 37 | **4**（+ 跨卷/工具/门槛共 9 问） | **0** | **5** | **0** | **4** | **8** / **8** |

> **关键发现**：四卷归属诊断码的 `spec_corpus` 覆写与 `35` 号同步公理语料**已全部 100% 为 `run` 通过（0 缺口）**，`E0109` 同步门禁**已 100% 放开**。真正阻碍升格的四类实打实工作是：① **工具能力缺口**（`spec_audit.ts` 当前不识别 `jenny expect=CODE` 断言，无法机检 `G-05` 负例块）；② **`next/05` 4 项未拍板/未编号条文（`Q1`–`Q4`）** 与跨卷陈旧/矛盾条文（`G-36`、`G-52`）；③ **5 条安全类诊断码缺运行期绕检后果测试**（`E0310`、`E0335`、`E0208`、`E0213`、`E0215`）；④ **4 处混写示例块拆分与 8 条 D3 + 8 条 D3f 归零**。

---

## 3. `S2.8` 拆单方案

### 3.1 设计原则与“零中间态”核查

1. **严守规范变更 SOP §3 第 3 步（同批落地）**：任何会导致规范与编译器/真值源/语料/审计工具产生语义分叉的改动，**必须放在同一切片内同批落地**，绝不把“改规范”与“改编译器/工具/语料”拆成两单造成中间态。
2. **工具先于拆块**：`G-05`（判据 4）要求“反例示例块标注期望码，`spec_audit` 零意外诊断”，但现行 `spec_audit.ts` 对任何报诊断的非 `fragment` `jenny` 块均计 D3。把 `spec_audit.ts` 的 `expect=` 断言能力与 `D5` 扩口匹配（补入 `待\s*dry-run` 与 `待用户裁定`，消除漏扫）作为前置工具单 **`S2.8-0b`**（或合并进 `S2.8-1`），即可让后续三卷每单一合入就由 `E15` `spec_audit` 锁死零回退。
3. **写盘冲突隔离**：`next/07`、`next/05`、`next/04`、`next/03` 四卷彼此独立，但都会往 `compiler/tests/runtime/exec_tests.ts` 追加绕检用例，且 `next/05`/`next/04` 均可能触及 `next/08`（若 `Q2`/`Q3` 选改码或 `S2.8-Z` 统一翻状态）。**方案将 `next/08` 状态翻转（`vnext` → `现行`）统一收口到最后一单 `S2.8-Z`**（或由各卷单只改本卷，避免多单抢改 `next/08` 与 `diag-sync` 生成物）。
4. **独立验收线执掌升格印章**：卷首成熟度改“现行”、[`docs/design/specs/README.md`](../../design/specs/README.md) §2 状态栏升格、[`vnext_domain_maturation_plan.md`](../vnext_domain_maturation_plan.md) §8 闭环与阶段 2 升格复验报告，全部留到 **`S2.8-Z`** 在全量留出探针 + `regress --full --with-cli` + 多种子 `fuzz` + GC 四项审计全部通过后执行，不提前由实施线自签“现行”。

### 3.2 切片划分总表

| 切片 ID | 范围与交付物 | 规范变更 SOP 级别 | 是否改编译器 / 工具 | 执行轨道 | 预计规模（目标值，待实测） | 用户前置裁定 | 依赖与并行性 |
| :--- | :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **`S2.8-1`**<br>工具增强 + `next/07` 收口 | ① `compiler/tools/spec_audit.ts` 支持 `jenny expect=CODE[,CODE]` / `expect=-` 断言校验并补全 `D5` 扩口正则（补 `待\s*dry-run` / `待用户裁定`），配工具单测；<br>② 清理 `next/07` 全部 6 处类 ① 标记（含 L85 `NeedsDrop` 残留），标注 §3.1 #4 / §5.1 跨 `.await` 为 `【v0.4/M6 生效】`；<br>③ 补齐 `next/07` 段#0 桩声明使其 `D3=0, D3f=0`；<br>④ 新增 `E0310` 绕检运行期用例（`exec_tests.ts`）。 | **C 级**（文书清理 + 既有 `E0310` 对齐，零语义变更） | **是**（仅工具 `spec_audit.ts` + 运行期绕检单测；不改编译器前端语义） | 自动编排（独立 batch） | 约 4～6 文件，~200 行改动（目标值，待实测） | **`Q6`**、**`Q8`** | **前置首单**（`S2.8-2`/`3`/`4` 均依赖 `spec_audit.ts` 的 `expect=` 断言） |
| **`S2.8-2`**<br>`next/05` 裁定落地 + 拆块 + 绕检 | ① 按用户对 **`Q1`–`Q4`** 裁定同批落地 `G-49`/`G-50`/`G-51`（若取推荐方案：改 `next/05` §5.1/§4.1/§5.2、`core/02 §3.5`、`next/08` `E0348` 并跑 `diag-sync`，零编译器前端改动；若任一裁定选改检查器，则同单同批改编译器 + 语料）；<br>② 清理 `next/05` 10 处类 ① 旧标与 2 处 D1 引用；<br>③ 拆分段#3/#6/#7 三处混写块并补段#1/#2/#4/#5 桩声明，达成 `D3=0, D3f=0`；<br>④ 新增 `E0335` 绕检运行期用例（`exec_tests.ts`）并更新 `spec_gap_ledger.md` `G-49`–`G-51`。 | **B 级**（`G-49`/`G-50`/`G-51` 裁定回填，同批 `diag-sync`） | **视 `Q1`–`Q4`**：取推荐方案时仅新增绕检测试（不改编译器）；若 `Q1`/`Q3` 选扩展，则**同批改编译器与语料** | 自动编排（独立 batch） | 约 6～10 文件，~350 行改动（目标值，待实测） | **`Q1`**、**`Q2`**、**`Q3`**、**`Q4`** | 依赖 `S2.8-1`；与 `S2.8-3` **串行**（共享 `exec_tests.ts` 与潜在 `next/08`）；若 `S2.8-3` 独立拆绕检测试文件则可按文件分片并行，**默认建议串行防冲突** |
| **`S2.8-3`**<br>`next/04` 收口 + 跨卷对齐 | ① 清理 `next/04` 15 处类 ① 旧标与实质陈旧条文（§1.1 L163/L168 `@safe` 残留、§4.2 L390、§6.3 L526 冻结 `Vec`、§6.6 L568 **`G-36`**）；<br>② 修订段#0/#2/#4/#5/#6/#7/#8（删 3 处过时 `@safe` 消 `W0307`、补 2 处类型标注消 `E0311`、拆分段#8 `W0306` 混写块、补桩），达成 `D3=0, D3f=0`；<br>③ **跨卷同批对齐（`G-52`）**：更新 `core/00`（§1 L22、§3.2 L92、§4.1 L113–L133 去掉冻结 `Vec` 与 `W0204`、§7.2/§12 去掉退役 `E0706`、附录 B 注记）、`core/05` L152（关 `ArenaStorable` 待裁定）、`next/00 §6.1` L432（按 **`Q5`** 删 `arena fn 🔬`）并更新 `spec_gap_ledger.md` `G-36`/`G-52`。 | **B 级**（纠正 `core/00` / `next/04` / `next/00` 跨卷矛盾，均按既定拍板 + `Q5`） | **否**（纯规范 + `spec_audit` 零诊断验证；`next/04` 绕检 `ANV-1`–`ANV-10` 已全覆，0 缺口） | 自动编排（纯文档 + 跑 `spec_audit` 回归，建议不开 `skip_regress` 以自动验证 `E15`/`E16`） | 约 6 文件，~260 行改动（目标值，待实测） | **`Q5`** | 依赖 `S2.8-1`；与 `S2.8-2` 无重叠规范卷（除 `spec_gap_ledger.md`），**若 `S2.8-2` 不改 `core/00`/`next/00`，两者可选择串行或微调隔离并行；推荐 `S2.8-1 → S2.8-2 → S2.8-3` 串行稳推** |
| **`S2.8-4`**<br>`next/03` 同步主体闭环 | ① 清理 `next/03` L170/L348/附录 B #13–#14/§10 场景 4 滞后文字，修订段#1 L545 脱糖块使其 `D3=0, D3f=0`；<br>② 补齐 `E0208`、`E0213`、`E0215` 三条安全类码的 `--unchecked` 绕检运行期后果验证用例（`exec_tests.ts` 或独立 `gc_bypass_tests.ts`）；<br>③ 清理 `defect_ledger.md` 滞后格（`03/F-6`–`F-9`、§C.1 `#6`、`RISK-1`）。 | **C 级**（文书滞后同步，不改 `next/03` 成熟度） | **是**（仅新增 3 条绕检运行期用例，不改编译器语义） | 自动编排 | 约 4 文件，~220 行改动（目标值，待实测） | 无新增语义裁定 | 依赖 `S2.8-1`；与 `S2.8-3` 零文件重叠，**可与 `S2.8-3` 并行**（若绕检测试放独立 `gc_bypass_tests.ts` 则与 `S2.8-2` 也零重叠） |
| **`S2.8-Z`**<br>全量独立复验与正式升格收口 | ① 独立验收线跑全量门禁：`regress --full --with-cli`、`regress --catalog`、多种子 `fuzz.ts`（常规 + `--gc-audit=stress`）、GC 四项独立真值审计、`formal_check.ts`、全量留出探针（覆盖四域交叉场景）；<br>② 产出阶段 2 升格独立复验报告（`docs/tests/2026-12-XX_s2_8_promotion_acceptance.md`）；<br>③ 验收通过后执行升格落笔：翻新 `next/07`/`next/05`/`next/04` 卷首成熟度为“**现行**”、更新 `next/03` 卷首与 `docs/design/specs/README.md` §2 状态栏、按 **`Q7`** 翻转 `next/08` 对应诊断码与故障状态并跑 `diag-sync` + 四检查、更新 `vnext_domain_maturation_plan.md` §8 与 `s2_closure_execution_plan.md` / `MEMORY.md` §1 解锁 `M0.2.3`。 | **B 级**（`next/08` 状态翻转 + `diag-sync` + 规范成熟度升格） | **是**（仅 `diag-sync` 生成物 + `tests/diagnostics/run_tests.ts` 计数/状态断言同步） | **独立验收线主导**（实施/收口提交由验收通过后落笔，或拆为“复验报告 → 升格收口单”） | 约 10～14 文件，~300 行改动 + 验收报告（目标值，待实测） | **`Q7`**、**`Q9`** | 强依赖 `S2.8-1`–`S2.8-4` 全部合并入 `develop`；**严禁提前执行** |

### 3.3 依赖图与并行窗口

```mermaid
flowchart LR
  U["用户拍板 Q1-Q9"] --> S1["S2.8-1: spec_audit expect= + next/07 + E0310 绕检"]
  S1 --> S2["S2.8-2: next/05 裁定同批落地 + 拆块 + E0335 绕检"]
  S1 --> S3["S2.8-3: next/04 清理拆块 + G-36/G-52 跨卷对齐"]
  S1 --> S4["S2.8-4: next/03 同步文书 + E0208/0213/0215 绕检"]
  S2 --> SZ["S2.8-Z: 全量独立复验 + 升格现行 + next/08 翻转"]
  S3 --> SZ
  S4 --> SZ
```

- **可并行组合**：`S2.8-1` 合并后，若将 `S2.8-4` 的 3 条 GC 绕检测试放在独立测试文件（不碰 `exec_tests.ts`）且不碰 `spec_gap_ledger.md`，则 **`S2.8-3` 与 `S2.8-4` 可完全并行**；`S2.8-2` 涉及 `exec_tests.ts`、`spec_gap_ledger.md` 及潜在 `next/08`，建议与 `S2.8-3` 串行（或 `S2.8-2` 先行、`S2.8-3`/`S2.8-4` 并行）。
- **零中间态核查**：
  - `S2.8-1` 仅增强 `spec_audit.ts` 工具并清理 `next/07` 既定滞后文字，无规范-编译器分叉；
  - `S2.8-2` 将 `Q1`–`Q4` 裁定的规范改动、`next/08`/`diag-sync`、以及（若涉及）编译器与 `spec_corpus` 锁在同一单内，零中间态；
  - `S2.8-3` 全部是对已落地规则（`P-07 §3.3`、`P-35`、`G-04`、`P-33`）与 `Q5` 的跨卷文书对齐，零编译器分叉；
  - `S2.8-Z` 在 `next/08` 状态翻转时同批跑 `diag-sync` 与 `diagnostics/run_tests.ts`，零真值源漂移。

### 3.4 与 `Slice C`（`D41` 求解器重构）及红队台账 `D335`/`D337`/`D338`/`D339` 的排期关系

1. **`Slice C`（`D41` 局部双向约束求解重构，设计单 `T-20261202-slice-c-solver-design`）**：按 `S2.8-0` 盘点结果，`S2.8-1`–`S2.8-4` 的主体工作是规范文档、示例拆块、`spec_audit.ts` 与运行期绕检测试，**几乎不改 `verify/decl_check/` 类型求解器**（除非用户在 `Q1`/`Q3` 选扩展前端检查）。因此 `Slice C` 的实施切片与 `S2.8-1`–`S2.8-4` **几乎零文件冲突**，既可在设计单拍板后**与 `S2.8-2`–`S2.8-4` 并行推进**，也可排在 `S2.8-Z` 之前汇合，确保 **`S2.8-Z` 的全量复验覆盖 `Slice C` 合并后的编译器**，满足“先合入 `Slice C` 再进 `C99-0`”。
2. **2026-12-02 红队新登记的四条 🔴 Major 缺陷（`D335`、`D337`、`D338`、`D339`）**：均已在 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 排入 `std` Phase 1.1 前置切片（`Builtin-Prep-1`/`Builtin-Prep-3`/`Std-Prep-DropEff`），但其中 **`D335`/`D337` 直接影响可变切片 `[]T`（`new stack [n]T` 的直接产物）的元素冻结健全性**，**`D339` 影响 `handle(own)` 在白盒容器中的 `Send` 判定**。是否要求 `D335`/`D337` 在 `S2.8-Z` 升格门禁前先关闭，单列于 §4 **`Q9`** 请用户拍板。

---

## 4. 待用户裁定项（集中裁定表）

以下汇集本轮盘点检出的全部 **9 项**待裁定事项（4 项语义/条文未决 + 1 项跨卷矛盾 + 1 项工具口径 + 3 项升格门槛/排期口径），建议用户一次集中拍板，拍板后即可无缝起草 `S2.8-1`–`S2.8-Z` 交接单：

| 编号 | 归属 / 台账 | 出处与现状（基线 `3ef12c27`） | 候选方案 | 推荐与理由 |
| :-: | :--- | :--- | :--- | :--- |
| **`Q1`** | `next/05` / **`G-49`** | [`next/05 §5.1`](../../design/specs/reference/12_handle_and_runtime_borrow.md) L401 写 `rcheck(x) { ... }` 内“对清单内对象的下标、字段访问与**只读方法调用**”进入 `borrow T` 位产生读借用，但 L402 与卷首 L16 明文标注“只读方法调用规范未定义返回类型如何变 guard，检查器不识别、落 `E0345`——待用户裁定”。 | **A.** 删去“只读方法调用”，将 `rcheck` 隐式取读 guard 明确限定为清单对象的**下标与字段路径**（`v[i]`、`v.f`、`v.f[i].g`）；<br>**B.** 保留并补全语义（如仅限返回 `&`/视图或对返回类型做隐式 guard 包装）并同步修改编译器与 `jrt`。 | **推荐 A**。只读方法可返回任意新构造值（非指向宿主槽位的位置），强行包装为 `borrow T` 缺乏清晰锚定语义且引入新隐式魔法；选 A 与现行已验收实现一致，零编译器语义风险。 |
| **`Q2`** | `next/05` & `core/02` / **`G-50`** | [`core/02 §3.5`](../../design/specs/reference/08_ownership_and_borrowing.md) L297 与 [`next/05`](../../design/specs/reference/12_handle_and_runtime_borrow.md) L16 规定 `PlaceCall` 位置调用前缀仅允许内建白名单（`handle` / `arena(mut)` 的 `get_mut()?`），未写明非白名单内建方法（如 `weak()`、`is_borrowed()`）或非句柄/非 Arena 接收者作左值前缀时应报何码；现行检查器失败关闭报 `E0348` 并标“待用户裁定”。 | **A.** 追认现行 **`E0348_INVALID_LVALUE`**，写入 `core/02 §3.5` 与 `next/08` `E0348` 触发条件，并补正反例语料；<br>**B.** 为非白名单 `PlaceCall` 另设专用诊断码并在检查器区分。 | **推荐 A**。非白名单方法调用本质上不是可赋值左值位置，归入 `E0348_INVALID_LVALUE` 概念最直观、无需膨胀诊断码表，且与现行编译器零偏差。 |
| **`Q3`** | `next/05` / **`G-51`** | [`next/05 §4.1`](../../design/specs/reference/12_handle_and_runtime_borrow.md) L344 写“只读借入写 guard（`g: borrow(mut) T`）而从未写入给出警告……警告码随 vNext 警告码族编号定”；`next/08` 从未分配该码，检查器未实现。 | **A.** 从现行规范删去该强制警告承诺（或改记为未来可选 lint 建议，不作升格前置）；<br>**B.** 在 `next/08` 分配新 `W` 码并在 `S2.8-2` 同批实现“未写 `borrow(mut)`”数据流检测与正反例语料。 | **推荐 A**。按 `S2.8`“只修复验问题、不夹带新特性”原则，此项属代码风格 lint 而非内存安全规则；选 A 避免规范带未落地承诺升格，未来若需可随统一 lint 提案立项。 |
| **`Q4`** | `next/05` / **`G-51`** | [`next/05 §5.2`](../../design/specs/reference/12_handle_and_runtime_borrow.md) L421 写“另设禁 fallback 标注供性能关键区强制静态”；`next/09` 未登记、无语法设计与语义规则。 | **A.** 撤出该句（或移入未来提案候补注记，不作为现行卷承诺）；<br>**B.** 暂缓 `next/05` 升格，先立 A 级提案设计与实现该属性。 | **推荐 A**。`rcheck` 已是显式 opt-in 围栏，未写 `rcheck` 本身就强制静态检查；“禁 fallback 标注”目前零刚需且无设计，撤出即可消除空头承诺。 |
| **`Q5`** | `next/00` / **`G-52`** | [`next/00 §6.1`](../../design/specs/reference/02_type_system.md) L432 闭包捕获表仍写 `arena fn（🔬 闭包 × Arena 语义单独立项，命名提案 §4.5）`，与同卷 §1.7.1 L175–L176（`arena × fn = ❌ E0304`，31 号 `C-71` 已点名）直接矛盾。 | **A.** 删去 §6.1 L432 中的 `arena fn（🔬…）`，统一以 §1.7.1 `arena × fn = ❌ E0304` 为准；<br>**B.** 保留 `arena fn` 为未来单独立项特性并在 §1.7.1 加注说明。 | **推荐 A**。`P-07 §3.3.3` 后 `ArenaStorable` 要求平凡无析构，`arena fn` 在 §1.7.1 与编译器/Lean 形式化模型 `FM01` 中均已明确为 `E0304`；删去 L432 残留可一次性闭环跨卷一致性。 |
| **`Q6`** | `next/07` 门槛 | [`next/07`](../../design/specs/reference/10_stack_dynamic_alloc.md) 同步子集（`new stack [n]T { fill: v }`、动态可扩容帧栈、`E0309`/`E0310`/`W0303`/`BAD_LENGTH`）已全落地，但 §3.1 #4 / §5.1 跨 `.await` 条款及 35 号 `A7-N4` 依赖 M6 `async fn`（`E0109` 门禁内，v0.4 才放开）。 | **A.** 允许 `next/07` 升格“现行”，并在 §3.1 #4、§5.1 及卷首明确标注“跨 `.await` 条款随 M6 `async fn` 放开生效（当前处于 `E0109` 门禁内）”，35 号 `A7-N4` 维持 `parse` 至 M6；<br>**B.** 同步在 35 号补 1 条同步 `new stack` 逃逸用例（`run`）后再按 A 升格；<br>**C.** 等 v0.4 M6 放开 `async fn` 后再升格 `next/07`。 | **推荐 B**（含 A 的 M6 标注）。与 `next/05`（`A14-N1`/`W0201-P2/P3`）、`next/04`（`A14-N3/N4`）同口径：M6 并发耦合条款加注 `【v0.4/M6 生效】` 不阻塞 v0.2 同步升格；顺手补 1 条同步 `new stack` 公理例进 35 号成本极低且让判据 3 在 `next/07` 上不再只有 M6 条目。 |
| **`Q7`** | `next/08` 状态翻转口径 | `next/07`、`next/05`、`next/04` 升格现行后，其独有码（`E0227`/`E0326`/`W0201`、`E0322`–`E0329`/`E0331`/`W0306` 及句柄独有故障）应从 `vnext` 转“现行”；但有 4 个**跨卷共享码/故障**同时归属仍在“候选”的 `next/03` 或 `next/02`：`E0335`（`05`+`02`+`01`）、`W0308`（`05`+`03`）、`RUNTIME_BORROW_VIOLATION`（`05`+`04`+`03`）、`BORROW_COUNT_OVERFLOW`（`05`+`04`+`03`）。 | **A.** 凡**任一现行宿主卷**引用且同步路径已放开实装的共享码/故障，在 `S2.8-Z` 统一翻为“**现行**”（并在触发条件中注明 `next/03`/`next/02` 侧子分支随相应卷状态）；<br>**B.** 共享码维持 `vnext` 直到全部引用卷均升格现行（即等 v0.4）。 | **推荐 A**。编译器在现行代码下已实际触发 `E0335`/`W0308`/`RUNTIME_BORROW_VIOLATION`/`BORROW_COUNT_OVERFLOW`（例如仅使用现行 `next/05` + `next/04` 就会触发全部 4 项），翻为“现行”才符合 `next/08` 反映现行语言面貌的真值源定位。 |
| **`Q8`** | `G-05` / `spec_audit.ts` 工具口径 | `spec_audit.ts` 当前不解析围栏块上的期望诊断声明，导致规范正文中任何合法拆出的负例块（如 `next/04` 段#4 `E0322`、段#8 `W0306`、`next/05` 段#6 `E0112`）都会被计为 `D3`，无法达成判据 4“按块标期望码、`spec_audit` 零意外诊断”。 | **A.** 在 `S2.8-1` 扩展 `spec_audit.ts`：识别围栏属性 `jenny expect=E0322`（或逗号分隔多码）与 `jenny skip=m6`（仅检查解析、跳过 M6 门禁语义），断言实际诊断码集合与 `expect` 一致——一致则 0 诊断，不一致/缺码/多码才报 `D3`；同时扩展 `D5` 正则覆盖 `待\s*dry-run` 与 `待用户裁定`；<br>**B.** 不改 `spec_audit.ts`，把负例块一律写成 `jenny fragment` 或 `text` 规避 `D3`。 | **推荐 A**。方案 B 会让负例彻底脱离编译器机检，违背 `G-05`“示例即规范”初衷；方案 A 改动极小（~80 行），与 `k0_axiom_examples.ts` 既有的 `expect=` 风格一致，且能一劳永逸把 `G-05` 纳入 `E15` 常驻回归门禁。 |
| **`Q9`** | `S2.8-Z` 门禁与红队缺陷 `D335`/`D337`/`D338`/`D339` 的关系 | 2026-12-02 红队评审新登记 4 条 🔴 Major（[`compiler.md`](../../ledger/compiler.md) `D335`/`D337`/`D338`/`D339`），已排入 `std` Phase 1.1 前置切片；其中 `D335`/`D337` 涉及可变切片 `[]T` 的元素冻结健全性（`new stack [n]T` 产出 `[]T`），`D339` 涉及 `handle(own)` 在 `WHITE_BOX` 容器中的 `Send` 判定。 | **A.** 保持现状：`D335`/`D337`/`D338`/`D339` 走既定 `std` Phase 1.1 前置切片，`S2.8` 不等待它们，但在 `S2.8-Z` 升格报告中明文列为“已知开放健全性台账，须在 `M0.2.3` C99 后端开工前清零”；<br>**B.** 把 `D335`/`D337`（可变切片冻结）设为 `S2.8-Z` 升格门禁前置，须先合并 `Builtin-Prep-3` 再出 `S2.8-Z` 复验报告。 | **推荐 B**（或若 `Builtin-Prep-3` 排期紧接在 `S2.8-1`–`S2.8-4` 并行窗口内，可直接同批收口）。`next/07` 升格现行后 `new stack` 返回的就是可变切片 `[]T`，在 `S2.8-Z` 全量留出探针前先合入 `D335`/`D337` 可避免“刚升格就带已知 `[STALE_REF]`/`[UAF]` 开放单”。若用户希望 `S2.8` 严格独立于 `P-37`，选 A 亦清晰可控。 |

### 4.1 用户拍板结论（2026-12-02）

- **`Q1` = A**（`G-49`：`rcheck` 隐式取读 guard 限清单对象的下标与字段路径，删去“只读方法调用”）；
- **`Q2` = A**（`G-50`：非白名单 `PlaceCall` 作左值前缀追认现行 `E0348_INVALID_LVALUE`，回填 `core/02 §3.5` 与 `next/08`）；
- **`Q3` = A**、**`Q4` = A**（`G-51`：撤除 `next/05` 未编号未落地的“只读借入写 guard 警告”与“禁 fallback 标注”旧承诺）；
- **`Q5` = A**（`G-52`：删去 `next/00 §6.1` `arena fn（🔬…）` 残留，统一对齐 §1.7.1 `❌ E0304`）；
- **`Q6` = B**（`next/07` 升格现行，跨 `.await` 条款标 `【v0.4/M6 生效】` 并向 35 号补 1 条同步 `new stack` 逃逸例）；
- **`Q7` = A**（`S2.8-Z` 在 `next/08` 统一将独有码、[验收报告 §4.2](../../tests/2026-12-02_s2_8_0_inventory_acceptance.md) 补列的 `ARENA_STALE_ACCESS` 及 4 个有现行宿主的共享码/故障翻为“现行”）；
- **`Q8` = A**（`S2.8-1` 扩展 `spec_audit.ts` 支持 `expect=` 断言、扩口 `D5` 正则，并按[验收报告 §4.3](../../tests/2026-12-02_s2_8_0_inventory_acceptance.md) 对已升格卷增加 `D3/D3f/D5 = 0` 硬门槛）；
- **`Q9` = B（扩至全部 5 条红牌）**（与 Wave 2 出口核对裁定一致：`D335`/`D337`/`D338`/`D339`/`D342` 均在 `S2.8-Z` 出口复验前清零）；
- **拆单顺序确认**：按 §3（`S2.8-1 → S2.8-2 → S2.8-3 ∥ S2.8-4 → S2.8-Z`）推进。

---

## 5. 新登记台账清单与参考索引

- **本单新登记台账（[`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）**：
  - **`G-49`**：`next/05 §5.1` L401–L402 `rcheck` 围栏内只读方法调用产生 `borrow T` guard 规则缺失（对应 `Q1`）；
  - **`G-50`**：`core/02 §3.5` L297 / `next/05` L16 `PlaceCall` 非白名单方法/接收者静态诊断码未定义（对应 `Q2`）；
  - **`G-51`**：`next/05` 两处未编号未落地条文——§4.1 L344 只读 `borrow(mut)` 警告、§5.2 L421 禁 fallback 标注（对应 `Q3`/`Q4`）；
  - **`G-52`**：跨卷陈旧与矛盾条文汇总——`core/00`（§1/§3.2/§4.1/§7.2/§12）、`next/04`（§1.1/§4.2/§6.3）、`next/05`（§5.2 L420）、`next/00`（§6.1 L432 `arena fn 🔬`）、`core/05`（L152）滞后于 `P-07 §3.3`/`P-35`/`G-04`/`P-33`（对应 `Q5` 与既有拍板同步）。
- **既有相关台账（本单复核仍开放、已并入拆单）**：
  - **`G-05`**（示例即规范）：由 `S2.8-1`–`S2.8-4` 逐卷清零；
  - **`G-36`**（`next/04 §6.6` L568 措辞残留）：并入 `S2.8-3` 清理；
  - **`G-35`**（`runtime/03 §1` 滞后）：按 2026-11-25 决策仍留 `M0.2.3` C99 后端前统一更新，不入 `S2.8`。
- **上游与对照文档**：
  - [`next_full_implementation_plan.md`](../next_full_implementation_plan.md) §3.3 / §3.4 / §4
  - [`s2_closure_execution_plan.md`](./s2_closure_execution_plan.md) §5.1 / §6
  - [`vnext_domain_maturation_plan.md`](../vnext_domain_maturation_plan.md) §2 / §8
  - [`defect_ledger.md`](../../design/specs/tests/defect_ledger.md)
  - [`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md)
