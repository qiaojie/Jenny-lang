# `T-20261209-c99-3-diff-exit` 返工复核报告（C99-3 双后端黄金差分 `E50`、v0.2 准出、关闭 `D407` / `D425`）

- **验收线**：`claude-acceptance`（编排批次 `B-20261209-c99-3-diff-exit`，`ACCEPTING` 返工复核，2026-12-09）
- **复核对象**：`orch/T-20261209-c99-3-diff-exit` @ `965e858e`（返工实现提交 `c38c06b4`，其后 `a5397331` / `993899e0` 为日志与交接单文字，`98ff86dc` / `965e858e` 为编排状态同步；验收 worktree 起点 `e4d6911b`，仅多出批次 fuzz 种子登记）；对照 merge-base `144dde9a`（只读基线副本 `/tmp/jenny_orch_export_5hFoQ4`）
- **首轮报告**：[`2026-12-08_c99_3_diff_exit_acceptance.md`](./2026-12-08_c99_3_diff_exit_acceptance.md)（退回返工，清单 `R1`–`R5`）；留出探针仍在 [`2026-12-08_c99_3_diff_exit_acceptance_probes/`](./2026-12-08_c99_3_diff_exit_acceptance_probes/README.md)
- **文件名说明**：按编排提示词要求命名为 `2026-12-08_…`（实际复核日期 2026-12-09）。
- **宿主**：Linux `aarch64`（2 vCPU），`clang 21.1.8`；按用户裁定 `Q1 = A`，真 32 位原生运行与 Windows 全量差分不在本机范围。
- **结论**：**已验收**（附告知事项；`R1`–`R5` 全部落实，三项注入变异都能让门禁变红，零健全性缺陷）

---

## 1. 主控门禁事实（直接采用编排事实块，未重跑）

| 项目 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 **50 / 50**（复用 PREFLIGHT `98ff86dc` 分项；`E49` 串联 `domains_modules_tests.ts` `D18`–`D21`；`E50` 通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=79 F=29 T=5 R=243 W=122 K=47 G=12`（与实施日志 §11.2 一致） |
| `impact_scan` | 预测外变化 **0** |
| 新种子 `fuzz` | `1031843004`：健全性 0 / 0；`--gc-fault` `1031843005`：0 / 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

## 2. 验收线补充实测（`/tmp` 副本，提交态 `965e858e`）

| 命令 | 结果 |
| :-- | :-- |
| `node tools/c99_diff.ts`（`E50` 常驻档） | exit 0，`runtimeDiffPassed=75`、`compileOnlyDriverLimitPassed=4`、`exempt=0`、`failed=0`，**30.58 s** |
| `node tests/c99/domains_modules_tests.ts`（`E49` 串联） | **21 / 21** 通过（`D20-3` 新形态） |
| `node tools/c99_diff.ts --full --sanitize --fuzz-samples 100 --seed 1031843001` | exit 0，`759 / 92 / 8 / 0`（runtime / DRIVER_LIMIT / exempt / failed），ASan / UBSan / LSan 零报错，**226.47 s** |
| 全量档实际 `exempt` 集合 | `E0112-P1`、`E0204-P1`、`E0204-P2`、`E0305-P3`、`E0318-P1`、`E0345-P12`、`E0505-P1`、`W0302-P1`（6 条显式白名单 + 2 条用例头 `// expect:` 含 `E0109`），与新不变量 `exempt ⊆ EXPLICIT_EXEMPTIONS ∪ expectE0109Ids` 吻合 |

## 3. 返工项逐条复核

| 返工项 | 代码 / 文档核对 | 变异自证（`/tmp` 副本，测完复原） | 判定 |
| :-- | :-- | :-- | :-- |
| **R1** 豁免失败关闭 | `c99_diff.ts` G5：`DRIVER_LIMIT` 分支捕获 `C99UnsupportedError` 一律 `fail`，不再按 `phase` 自动豁免；`E0109` 自动豁免只认用例头 `/^\/\/\s*expect:.*\bE0109\b/m`；汇总断言 `exempt ⊆ EXPLICIT_EXEMPTIONS ∪ expectE0109Ids`，违例追加 `G5:exempt_invariant_violation:<id>` 判失败 | **V11**：向 `E0207-P1` 注入 `C99UnsupportedError(v0.3)` → 常驻档 **exit 1**（`failed=1`）；`--full --filter E0207-P1` → `failed=8`（`P1`、`P10`、`P11`、`P13`–`P17`）。**V11b**：向 `W0304-P1` 注入 `v0.4` → **exit 1** | ✅ 根本 |
| **R2** `gc_shadow` 跨后端覆盖 | 第 7 类新增逐 `(cFrameId:cObjId)` 非空 `set` 多重集覆盖（`jrt` 次数 ≤ C99 次数，否则失败）；第 12 类共同 `gc_safepoint_audit` 处校验 `jrt` 活根（经 objId 双射）⊆ C99 活根集 | **V12a**（抑制非空 `set` 发射）：G4 4 处失败“C99 缺失非空 gc_shadow set 覆盖（frame:obj=1:1）：jrt=4 vs c99=0”等。**V12e**（objId 错 +1000）：变红。**V12f**（非空 `set` 后补发空 `set`，模拟仅黄金流提前清槽）：`04_cyclic_stress` 经活根检查变红“共同安全点 04_fallback_sweep_cycle.jn:25 C99 影子栈缺失活根覆盖：jrt objId=1(->1) 不在 C99 活根集 {}” | ✅ 根本（覆盖面见告知 4） |
| **R3** `E49 D20-3` 实锁 | `domains_modules_tests.ts` `D20-3` 改为 `struct Item { pub n: i64 }` + `struct Bag { pub items: Vec<heap Item> }`、`items: own v`；断言 `bagGuards.length >= 1`、全部 `Read`、无 `upgrade` | **V5**（`for_unique_iter` 强制 `RESERVE`）：`E49 D20` 变红。**V7**（撤去两阶段 `Reserve→Write` 升级）：G4 `03` `gc_guard` `jrt=8 vs c99=6` 变红 | ✅ 锁有效 |
| **R4** 台账事实订正 | `D431` / `D433` 复现路径改为真实夹具 `02_composite_drop_hook.jn`、`04_fallback_sweep_cycle.jn`、`01_lifecycle_shadow_weak.jn`（三文件均已核实存在）；`D434` 改为 `E49 D20-3` 实锁描述 | — | ✅ |
| **R5** 日志 / 代码 / L2 报告如实订正 | `emit_expr.ts` 删除不可达的 2c 窄化接收者解包分支（注释说明 `emitIdentExpr` / `emitFieldExpr` 已解包）；`type_subst.ts` `tryResolveConcreteAssocProj` 撤回冗余去重，回到 `chosenList.length !== 1 → null`（配对 `.jni` / `.jn` 去重已由 `buildAssocTypeIndex` 的 `dedupKey` 完成）；日志 §10.1 #2 / #5 改写如实（基线 CLI 本可过 `E0114-P16`，实际修复是 `c99_diff` 补载配对 `.jni`）；L2 报告改为双口径：`readelf -SW` 纯 ELF `.text` 节（空程序 **436 B**，与首轮验收线实测一致）与 `size` `text` 列（2,392 B），`rc_only` 对 `cyclic` 缩减分别为 45.9% / 36.8% | 删除死分支与撤回去重后，上述 `E50` 常驻档、全量 `--sanitize` 档与 `E49` 均仍全绿 | ✅（L2 的 12,248 / 22,656 B 等基准数字采信实施方提交态实测，验收线只复核口径与空程序 436 B） |

## 4. 修法性质独立判定

| 修复 | 性质 | 依据 |
| :-- | :-- | :-- |
| `D407`（别名路径头解析） | **根本** | 首轮已证：撤回 `emit_pat.ts` / `mono.ts` 别名展开后 `E49 D18` 精准变红；五维留出探针（本地、成员导入改名、模块限定别名链、同名异源、`impl` 与泛型体内）`jrt` ↔ C99 一致，基线 C99 报 `UNRESOLVED_IDENT`。返工未触及该路径，复跑仍绿 |
| `D425`（`String` / 切片等按 `by_const_ptr` 降级） | **根本** | `R08 §2.6` 与 `P-01 v2.2 §4.1` 回填与 `Q2=A`、`abi.ts` 实现一致；全量 `--sanitize` 档零报错 |
| `R1` / `R2` 门禁补强 | **根本** | 失败关闭不变量与覆盖校验在工具内落实，变异自证有效 |
| `R3` 测试锁 | 根本（锁） | V5 变红 |

无新增临时补丁；不涉及退役计划登记。

## 5. 台账、提案与计划收尾（本提交）

- `docs/ledger/compiler.md`：`D407`、`D425` 总览状态改为“已验收”，各自状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**”。`D431`–`D435` 保持开放（`D435` 为首轮验收线登记，基线既有、范围外）。
- 提案状态行：`P-04`（`gc_acyclic_compile_option_proposal.md`）、`P-01`（`target_abi_and_32_64_layout_proposal.md`）卷首最新“> **状态”行末尾，以及提案总表 `P-01` / `P-12` / `P-04` 三行状态栏末尾，追加“→ **已验收（报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**”；批次对账表未动。`P-12` 正文卷首的状态行是列表格式“- **状态（2026-12-09 实施完成）**”，不是“> **状态”，验收线写入钩子（`accept_rules.ts` 只放行 `^> **状态`）拒绝修改，故 `P-12` 正文状态行**未追加**，只改了总表行；需由用户或实施线补上（见流程摩擦）。
- `docs/plan/todo.md`：`C99-3` 勾选并追加结论；新增一条 `- [ ]`“`C99-3` 后续（`Q1=A` 延后项）”，记录 aarch64 原生 32 位真机运行、32 位 `P-40` L2 基准与 Windows 全量差分。
- 种子：`1031843004` / `1031843005` 已由 `e4d6911b` 登记。

## 需留意事项（告知）

1. **`D435` 仍开放**（🟡 Minor，基线既有、范围外）：检查器把别名记录变体构造 `C.Rec { x: 9 }` 误报 `E0345`、把 `raise EA.Rec { code: 7 }` 误报 `E0203`；需另行开单，不计入本单 `soundness_defects`。
2. **32 位与 Windows 未验**（`Q1 = A`）：本机只核对 `--bits32` 失败关闭与 `E50` 32 位前端 + 代码生成检查；真 32 位原生运行、32 位 `P-40` 基准与 Windows 全量差分已登记为 `todo.md` 后续项，补跑前不得宣布双平台准出。
3. **白名单口径**：`E0318-P1`、`E0345-P12`（引用不存在的外部模块类型）不在交接单 §2.2 #4 列举清单里，判为合理排除；已受新不变量约束，增删须改 `EXPLICIT_EXEMPTIONS`。
4. **活根覆盖检查的实际覆盖面**：共同 `gc_safepoint_audit` 落点目前只有 `04_fallback_sweep_cycle.jn` 这一类夹具会触发，V12f 也只在该夹具变红；其余夹具靠逐帧非空 `set` 多重集检查兜底。后续新增 GC 黄金夹具时建议带上审计安全点。
5. **`D431` / `D433` / `D434`** 仍是开放的已知差异（析构时序、`weak.upgrade` 事件、守卫粒度），已按真实夹具与实锁订正，留待后续单处理。
6. **`for_unique_iter` 改动行为中性**：基线已发 `Read`，本单改为按中立层 capabilities 推导，不改变产物。

## 流程摩擦

1. `P-12` 正文卷首状态行用列表格式“- **状态**”，与其余提案的引用格式“> **状态”不一致；编排提示词要求验收线在该行追加“已验收”，但验收写入钩子只放行“> **状态”开头的行，导致正文无法收尾（总表行已收尾）。建议统一 `P-12` 卷首格式，或让钩子同时放行“- **状态”。
