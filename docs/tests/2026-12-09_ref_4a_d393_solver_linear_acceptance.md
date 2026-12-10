# T-20261209-ref-4a-d393-solver-linear 独立验收报告（`Ref-4a`，关闭 `D393`）

- **验收方**：claude-acceptance（编排批次 `B-20261209-ref-wave0`）
- **验收对象**：工作分支 `orch/T-20261209-ref-4a-d393-solver-linear` 提交 `bc12bf66`（实现提交 `96a5a6e3`），merge-base `5f3347ff`，对照基准 `develop`
- **验收日期**：2026-12-10（报告文件名按编排提示词定为 `2026-12-09_…`）
- **交接单**：[`docs/handoff/T-20261209-ref-4a-d393-solver-linear.md`](../handoff/T-20261209-ref-4a-d393-solver-linear.md)
- **任务日志**：[`docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md`](../log/tasks/T-20261209-ref-4a-d393-solver-linear.md)
- **留出探针**：[`2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/`](./2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/)
- **结论**：**退回返工**（实现与基线逐节点等价、性能达标；仅缺测试锁——验收线撤回变异 A7 / A9 在 `regress` 全量 50 / 50 下仍全绿，按验收 SOP §4 第 3 条判漏测）

---

## 1. 摘要

本单把 `decl_check` 里左深二元链的检查耗时从约 $\Theta(N^3)$ 降到近线性：改了求解器等价类合并（P1）、`synthMemo` 缓存推不出 / 占位结果与探阶段会话级记忆（P2）、探阶段二元链摘要压缩（P3）、字面量位掩码（P4）、`probeRef` 二元链记忆化（P5）、诊断区间索引（P6），并在 `E38` 加了两条动态生成的深链守卫。

验收线独立核对：

- **等价性**：8 个五维留出探针文件 + 2 个对抗探针文件，与 merge-base 基线逐节点对拍（诊断码、位置、`e.ty` / `e.coerce` / `e.inst` / `e.ext`）**0 差异**；
- **性能**：同机实测 `N = 900` 深链全部在 34–152ms（基线 `N = 200` 已需 0.35–4.9s）；
- **防线**：`E38` 组合撤回 M1 复现变红；`litFlagsOf` 合取改析取（A5）、`FC-R4A-5` 护栏撤回（A8）均被 `E47` 抓到；
- **缺口**：`probeRef` 记忆化（`FC-R4A-8`）的两条关键分支——左侧判定为空时继续下探右操作数（A7）、缓存命中时还原 `lastGatedOwner`（A9）——撤回后 **`regress` 50 / 50 全绿**；A7 在验收线探针 `H08` 上确有可观测差异（多出 2 条 `E0348_TYPE_NOT_PROVABLE`，`r6` 的 `e.ty` 由 `bool` 变 `i64`、`ext` 丢失），说明这条新代码路径有真实语义却没有任何门禁锁住。

---

## 2. 导出副本门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（复用 PREFLIGHT 在 `96a5a6e3` 上的实测；`E16x --full --fast` 本次实跑通过；`E38` 5 / 5、`E47` 51 / 51、`E36` 0 冲突、`E37` 16 项一致） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S=98(+1) F=38 T=6 R=215 W=161 K=53 G=13`（与实施日志一致；`+1` 为 `literals.ts` 显式栈 `litFlagsOf`） |
| `impact_scan` | 可比文件 8924 个，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `847416014`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `fuzz --gc-fault` | 未跑（改动未触及 GC / 故障敏感路径） |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

---

## 3. 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :--- | :--- |
| `regress` 50 / 50、`E47` 51 / 51、`E38` 5 / 5 | 与主控事实块一致 |
| `patch_census` `S +1`，其余 `+0` | 与主控事实块一致 |
| `impact_scan` 预测外 0 | 与主控事实块一致 |
| `DeclCheckCtx` 叶字段 26 → 28 | 验收线逐接口计数：基线 `in 13 + ledger 4 + state 7 + cache 2 = 26`，待验 `13 + 4 + 8 + 3 = 28`，属实（基线注释写“28”为旧值，本单已更正） |
| M1 撤回 → `E38` 2 / 5 红（10.81s / 19.13s） | 验收线复现：撤回 `binInfer` + `synthMemo` 空 / 占位缓存 + `withProbe` 会话级 `probeSpineMemo` → `lit_u8_ovf450` **10.77s**、`err_field300` **19.05s**，2 / 5 红，属实 |
| `solver_diff` 7 集 0 差异 | 验收线在 `spec_corpus` / `k0` / `matrix` / `grid` 上用自建副本复跑（见 §5、§6 的 A6 / A7 行）基线 vs 待验 0 差异，属实 |
| `decl_only` `N = 900` 18–36ms | 验收线同机：`lit_u8_900` 39ms、`fld_900` 48ms、`shl_900` 34ms，量级一致 |

---

## 4. 修法性质独立判定

| 支柱 | 规则唯一定义处 | 判定 | 依据 |
| :-: | :--- | :-: | :--- |
| P1 `VarIdList` | `solver.ts` `catVarIds` / `flattenVarIds` | **根本** | 不可变拼接树 + 显式栈先左后右去重展平，与原 `dedupVarIds([...A, ...B])` 逐元素同序；`nullLeaves` 全文件只读首元素，改单字段 `firstNullLeaf` 等价 |
| P2 `synthMemo` / `probeSpineMemo` | `synth.ts` `synthOneNode`；`solver.ts` `withProbe` | **根本** | 缓存条件收紧到“非探、无新诊断、非壳”；`synthRaw` 传递调用面只有 `NewExpr` 读子节点 `.ty`（验收线复核 `synth.ts` / `call_sig.ts` / `operators.ts` / `member_access.ts` 对 `.inst/.ty/.coerce/.ext` 的读点，结论同实施方），已由 `FC-R4A-5` 护栏覆盖；探阶段记忆只在 `withProbe` 生命周期内存活 |
| P3 `BinInferSummary` | `solver.ts` `summarizeInferTy` / `materializeBinSummary` / `finishBinaryNode` | **根本** | 只在 `withProbe` 只读会话开启，`FC-R4A-1` 四处断言阻止外泄；未完成约束或复合结构一律 `uncacheable` 退回原逻辑；`hasOuterWant` 只在 `shellForm === "if"` 时影响合流（`solver.ts:806`），壳一律标 `hintDep` |
| P4 `litFlagsOf` | `literals.ts` | **根本** | 9 位掩码按节点种类穷举，`BinaryExpr` 取合取、族位取并，与原三个遍历函数 + `litFits` 逐分支等价；未识别节点返回 0（失败关闭） |
| P5 `probeRef` 记忆化 | `unprovable.ts` `probeRef` | **根本** | 原实现对 `BinaryExpr` 走通用 `Object.entries` 分支，键序 `left` 先于 `right`，命中第一个非空判定即停；新实现左先、左非空即停、否则取右，判定等价；**但缺测试锁（见 §6 A7 / A9）** |
| P6 `diagIdx` | `context.ts` `errReportedAt` / `diag` | **根本** | 原 `spanWithin` 比较文件名，新索引按文件分桶，等价；`ledger.out` 全仓无截断 / 替换（`grep` `out.length =` / `splice` / `pop` 0 命中），只追加前提成立；`diag` 去重桶键与原比较字段一致（原比较本就不含文件） |
| `E38` 两条新守卫 | `check_perf_guard.ts` | **根本** | 动态生成，不入库大文件；带 `expectCodes` 的探针按 `--ai-json` 精确多重集判定 |

无 `// TEMP`、无平行状态表、无按语法形状特判；新增状态全部挂在 `dc.state.extentMemo`（随 `inSettleExtent` 销毁）与 `dc.cache.diagIdx`。

---

## 5. 五维留出探针（与 merge-base 基线逐节点对拍）

方法：把探针目录拷进基线副本与待验副本（均在 `/tmp`）的 `compiler/tests/spec_corpus/ZZACC*/`，在待验副本运行 `node tools/solver_diff.ts --base <基线副本> --cur <待验副本> --sets spec_corpus`。结果：**3231 单元（3222 条现有语料 + 9 个探针单元）、41223 个 Core 节点，预测外差异 0**。

| 编号 | 维度 | 构造 | 基线 vs 待验 |
| :-: | :--- | :--- | :--- |
| H01 | 1 本作用域 | 40 项字面量链进 `u8`、`-128` / `-(128)` 进 `i8`、`16777217` 进 `f32`、`2^53+1` 进 `f64`、`[3]u8` 多叶溢出 / 浮点叶、比较两侧 `b == 1+2+300+4`、移位位宽、`"s"` / `true` / `null` 错型叶 | 0 差异（19 条诊断逐条同码同位） |
| H02 | 1 本作用域 | `if` / `match` / `??` 壳作链首、40 项未窄化字段错链、窄化后字段链、`new heap B { v: 1+2+300 }` 再访问字段、闭包体链、`new heap Vec.new()` | 0 差异 |
| H03 | 2 成员导入与别名 + 3 模块限定 | 依赖包 `libq`：`import libq.{Byte, Q, idb}`，`-> Byte` / `-> libq.Byte` 链、`libq.K + …`、`libq.idb(1+2+300)`、`q.v` / `q.w` 字段链 | 0 差异 |
| H04a / H04b | 4 同名遮蔽成对 | 局部 `val n: u8` 与形参 `n` 遮蔽顶层 `fn n` vs 改名版 | 两树各自 0 差异；成对结论除 `E0316×2` 外一致（均为 `E0313` 于 5:57） |
| H05 | 5 泛型类型集 | `<T: u8 \| u16>` 溢出 / 越 `u16`、`<T: f32 \| f64>` 不可精确、`<T: i8 \| i16>` 负边界、泛型 `id(1+2+300)`、`invariant` 子句链 | 0 差异 |
| H06 | 5 `.jni` / `.jn` 配对 | 蓝图 + 实现：trait impl 方法体链、固有方法链 / 浮点混入、类型集函数、闭包体链 | 0 差异 |
| H07 | 对抗：摘要缓存 hint 键 | 同一含壳二元节点先无 hint（`solveInferExpr`）再以对侧 `u8` / `f32` / `i8` 为 hint 重探 | 0 差异 |
| H08 | 对抗：`probeRef` 记忆化 | 左子树判定为空、右操作数为导入但不可解析名（`1 + 2 + nowhere.k` 等 9 函数） | 0 差异 |

同机性能抽测（`decl_only.ts`，`gen_perf.sh` 生成，不入库大文件）：

| 形态 | 基线 `N = 200` | 待验 `N = 200` | 待验 `N = 900` |
| :--- | ---: | ---: | ---: |
| `lit_u8`（`1+…+1+300 -> u8`，`E0313×1`） | 1058ms | 33ms | 39ms |
| `fld`（`n.next.v + …`，`E0345×N`） | 4875ms | 23ms | 48ms |
| `shl`（`1 << 1 << …`） | 346ms | 15ms | 34ms |
| `shell`（`(if c {1} else {2}) + 1 + …`） | — | — | 152ms |
| `coal`（`(p ?? 1) + …`） | — | — | 56ms |
| `mixr`（`1 + … + a`） | — | — | 35ms |
| `flt`（`1 + … + 1.5 + 16777217 -> f32`） | — | — | 43ms |

全部零爆栈，诊断多重集与基线一致。

---

## 6. 撤回变异（`/tmp` 副本，每刀只改一处，测完删除）

| 刀 | 变异 | 运行 | 结果 | 判定 |
| :-: | :--- | :--- | :--- | :--- |
| A1 | 只关 `binInfer` 摘要（`binMap = null`） | `E38` | 5 / 5 绿（`lit_u8_ovf450` 1.02s）；`decl_only` `lit_u8_900` 39 → 1240ms | 单支柱冗余，见告知 2 |
| A2 | 只恢复 `synthMemo` 拒缓存 `null` / 占位 | `E38` | 5 / 5 绿；`fld_900` 48 → 479ms | 同上 |
| A3 | 只恢复 `errReportedAt` 线性拷贝扫描 | `E38` | 5 / 5 绿；`decl_only` 仍近线性 | 同上 |
| A4（= M1） | A1 + A2 + `withProbe` 不建会话级 `probeSpineMemo` | `E38` | **红**：2 / 5 超阈值（10.77s / 19.05s） | ✅ 锁住，复现实施方 M1 |
| A5 | `litFlagsOf` 二元节点标志位由合取改析取 | `E47` / `E16` | **`E47` 红**（`E16` 3200 / 3200 仍绿） | ✅ 锁住 |
| A6 | `lookupBinInfer` 忽略 `hintDep`，任一同环境条目即命中 | `E47` / `E16` / `solver_diff`（4 集 11012 单元 + H07） | 全绿、0 差异 | 防御性键；针对性探针 H07 亦无可观测差异，不要求补锁，见告知 3 |
| A7 | `probeRef` 记忆化：左侧判定为空时不再下探右操作数 | `regress` 全量 | **50 / 50 全绿**；`solver_diff` 现有语料 0 差异；**探针 H08 出现差异**：多出 `E0348_TYPE_NOT_PROVABLE`（10:30、11:25），`r6` 返回表达式 `e.ty` 由 `bool` 变 `i64` 且 `ext: "package"` 丢失 | ❌ **漏测**：新代码路径有真实语义而无门禁锁 |
| A8 | 撤回 `FC-R4A-5` `NewExpr` 失效护栏 | `E47` / `E16` | **`E47` 红** | ✅ 锁住，复现实施方 M3 |
| A9 | `probeRef` 缓存命中时不还原 `lastGatedOwner`（两处） | `regress` 全量 | **50 / 50 全绿** | ❌ **漏测**：该值写进 `E0339` / `E0345` 跳过审计的归属切片（`unprovable.ts:54,229`），`E34` 按归属切片计数，却无用例锁住 |

---

## 7. 健全性与台账核对

- 新种子 `fuzz` `847416014`：健全性缺陷 0 / 0，审计缺陷 0；留出探针未发现健全性缺陷。`soundness_defects = 0`。
- `docs/ledger/compiler.md`：本单只把 `D393` 总览行状态改为“已修，待独立验收”、去向填本单号，并在详情卡片状态轨迹末尾追加一项，未改写既有轨迹，合规。因结论为退回返工，**验收线本轮不追加“已验收”**。
- `regression_catalog.md`：`E38`（3 → 5 探针、判定口径、标定数据）与 `E47`（51 项）已同步，与实测一致。
- 未发现本单范围外的新缺陷，未新登记台账。

---

## 8. 结论与返工清单

**结论：退回返工**（`test_gap`：实现已核对正确，只缺测试锁）。

返工方在 `compiler/tests/sema/solver_tests.ts`（`E47`）补锁，**不改实现、不改语料期望**：

1. **锁 `FC-R4A-8` 右操作数分支（对应 A7）**：增一例，构造左子树 `probeRef` 判定为空、右操作数为“已导入但不可解析”的名字的左深链（可直接取验收探针 `H08_probe_ref.jn` 的 `r6`：`fn r6(s: S) -> bool { return 1 + 2 + nowhere.k }` 与 `r7`：`fn r7() -> i64 { return 1 + 2 + nowhere.k + 3 }`，配 `import nowhere`），断言诊断多重集不含 `E0348_TYPE_NOT_PROVABLE`，且 `r6` 返回表达式 `e.ty` 为 `bool`。在 `/tmp` 副本把 `unprovable.ts` `bin_right` 帧的 `if (lastVerdict !== null)` 改成恒真后，该例必须变红；实测结果写进撤回变异表。
2. **锁 `lastGatedOwner` 还原（对应 A9）**：增一例，让同一语句里对含延迟域宿主（`gated`）的二元链先后两次走 `reportUnprovable` / `probeRef`，中间夹另一归属切片的 `gated` 判定，断言第二次跳过审计记录里的归属切片与基线一致。在 `/tmp` 副本删掉 `unprovable.ts` 两处缓存命中时的 `dc.state.lastGatedOwner = …` 还原后，该例必须变红。若实测证明这条还原在任何可达路径上都不可观测，就在任务日志写明检索命令与证据，交验收线复核，不要硬写恒真断言。
3. 同步 `regression_catalog.md` 的 `E47` 行（用例数与覆盖面），在任务日志 §8.5 撤回变异表补 A7 / A9 两刀的实测结果，在交接单文末追加 `## 完成情况汇总（返工）`。

---

## 需留意事项（告知）

1. **实现等价性已核实**：五维 + 对抗留出探针与 merge-base 基线逐节点对拍 0 差异，主控 `impact_scan` 预测外 0、`fuzz` 0 / 0；返工只补测试，复核轮无需重做等价性对拍。
2. **`E38` 只锁组合撤回，不锁单支柱退化**：单独撤回 `binInfer` 摘要（A1）、`synthMemo` 空 / 占位缓存（A2）或诊断索引（A3）时 `E38` 仍全绿，`N = 900` 下分别退化到约 1.2s / 0.5s（约二次方）；只有三层一起撤回（A4 = M1）才超阈值。这满足 `D393` 关闭条件（防回到 $\Theta(N^3)$），但单支柱的 $O(N^2)$ 回归不在门禁覆盖面内，后续如要收紧需另加更大 `N` 的探针或分支柱守卫。
3. **`binInfer` 的 `hintDep` 键区分（A6）目前不可观测**：撤回后 4 个大集合与针对性探针 `H07` 均 0 差异，属防御性设计，本轮不要求补锁。
4. 验收线本轮未追加台账“已验收”，`D393` 保持“已修，待独立验收”，待复核轮通过后收尾。

## 流程摩擦

无。
