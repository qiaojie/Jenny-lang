# 返工复核报告：`T-20261201-s2-6-3-gen-integration`（`S2.6-3` 第 1 轮返工）

- **验收线：** `claude-acceptance`（2026-12-01，编排批次 `B-20261201-s2-6-3-gen-integration`）
- **验收对象：** `4395ec69`（返工实现提交 `2c73eb94`，相对上一轮 `5e89e2e5` 动了 `gc_rt.ts`、`jrt.ts`、`gen.ts`、`lower/gc_roots.ts` 与三个测试文件）
- **基线副本：** `/tmp/jenny_orch_export_hml5GC`（merge-base `ef362225`，只读）
- **首轮报告：** [`2026-12-01_s2_6_3_gen_integration_acceptance.md`](./2026-12-01_s2_6_3_gen_integration_acceptance.md)
- **探针：** 首轮格 [`2026-12-01_s2_6_3_gen_integration_probes/run_probes.sh`](./2026-12-01_s2_6_3_gen_integration_probes/run_probes.sh)；复核轮新增格 [`…/rework/run_rework_probes.sh`](./2026-12-01_s2_6_3_gen_integration_probes/rework/run_rework_probes.sh)
- **结论：** **待用户裁定**。缺陷 B、C 已根治；缺陷 A 在“关联函数 `T.f(…)` 的 `own` 形参接收无名临时”这一形态**仍复现**，默认 `"normal"` 档位下就会失败，与首轮缺陷 A 同根因。按 SOP §5 第 4 条，复核轮仍有本单健全性缺陷且同根因复发，须熔断交用户。

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 44/44（42 项复用 PREFLIGHT `60499605`，E16x 本次实跑 2795 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | S 66（-3）/ F 27（-1）/ T 9（+1）/ R 277 / W 125（-1）/ K 39 / G 10（+1） |
| `impact_scan` | 6804 个可比文件，预测外变化 0 |
| 新种子 `fuzz` | `696003002`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `E18` / `E20` / `E44` | 124 / 145 / 28 passed |
| `E23` / `E24` | 计数与起点逐位一致，审计缺陷 0 |

`patch_census` 的 T 比首轮的 8 多 1。验收线用 `5e89e2e5` 导出树对照实测，这 +1 全部在 `backend/lower/gc_roots.ts`（T 1 → 2），即新增的以 AST 节点为键的计划输出集合 `ownConsumedArgExprs`，与既有的 `tempRootByExpr` 同一形态，属于计划层契约字段，不是旁注补丁。S / F 两列没有变化；返工没有新增 `// TEMP` 标记。

## 2. 首轮缺陷复核

首轮探针目录在待验树上复跑：20 个单文件探针 × default / stress 共 40 次全部 `pass`，返回值与基线 `--gc-audit=off` 逐个一致（如 `p04` 964、`v6` 6、`w5` 4）。`x1` 与基线一致，报 `fault INDEX_OUT_OF_BOUNDS`。`n01` 生成代码仍逐字相同。2b 的 27 个旧探针在 `normal` / `stress` 两档下全部 `pass`（包括首轮失败的 `h06` / `h07`）。

| 缺陷 | 首轮形态 | 复核 | 加强探针（复核轮新增） |
| :-- | :-- | :-- | :-- |
| A（`own` 临时悬根） | `w1` / `w2` / `w5` / `p04` / `v4` | 已修 | `r01` 方法 `s.eat(new gc …)` ✅、`r02` 泛型约束 + `heap dyn` 方法 ✅、`r03` 函数值 / 结构体 `fn` 字段 / 闭包 ✅、`r04` 嵌套 `own` 临时链 ✅、`r05` 借用 / `own` 混排 ✅；**`r06` / `r07` / `r01` 中的 `Sink.make(new gc …)`、`pkg2` 跨模块 `Mk.build(new gc gl.Node …)` ❌** |
| B（`Vec` 脱离元素漏根） | `v1` / `v2` / `v5` / `v6` / `h06` | 已修 | `b01` 泛型 `own Vec<T>` ✅、`b02` `Vec<Vec<Wrap>>` `truncate` ✅、`b03` `heap` 内 `Vec` `clear` + `enum` 载荷 `Vec` ✅、`b04` `pop` / `remove` ✅、`b06` `Vec<gc G>` `clear` ✅ |
| C（异常弹帧崩溃） | `x1` | 已修 | `c01` 钩子内闭包故障 ✅、`c02` `ensures` 失败 ✅、`pair3` `.jni` 测试区故障后下一个测试照常 ✅ |

## 3. 仍存在的缺陷：关联函数 `own` 形参接收无名临时（缺陷 A 同根复发）

- **最小复现** `rework/r06_assoc_own_only.jn`：`impl Sink { fn make(own x: gc Node) -> i64 { val t: gc Node = new gc Node { v: 0 } … } }`，`main` 里写 `return Sink.make(new gc Node { v: 3 })`。`jenny check` 零诊断。
- **待验树（默认 `"normal"`）：** `violation [GC_AUDIT_DANGLING_ROOT] [STALE_SLOT_NOT_NULLED] 影子帧 #1(main) 槽位 <temp_arg#0>[0] 对应宿主槽 <临时> 已处于 moved，但影子槽未置 NULL（仍指向 Node#1）`；**基线：** `pass ret=6`。
- **跨模块同样失败：** `rework/pkg2/main.jn` 的 `assoc()` 调 `Mk.build(new gc gl.Node { v: 2 })`（`Mk` 经 `import gl.{Mk}` 导入），`normal` 与 `stress` 都报同一违例，基线 `pass`。同包里的模块限定自由函数 `gl.eat(new gc …)` 和本地同名借用函数 `eat(...)` 都通过。
- **定位（`rework/why.ts` 实测）：** `r06` 中 `main` 的 `FnShadowPlan.ownConsumedArgExprs` 为空（`tempRootByExpr` 有 1 项）。被调者是 `FieldExpr Sink.make`，没有 `declKey`，就地检查器也没有给它写 `ty`。返工新增的 `lower/gc_roots.ts` `resolveCallArgParamModes` 按语法形状分四路自己重新解析被调者（内建 `mem.replace`、函数值类型、实例方法、静态路径、自由函数，外加 `fnsByName` 裸名兜底），这一路没能对关联函数给出 `own`，于是 `gen.ts` 的 `shouldDeferCallArg` 不会提前移交、清槽。
- **同根判断：** 首轮缺陷 A 的根因是“`own` 消耗点识别不全，无名临时的根要到消费方返回后才清”。这次是同一张识别表漏了另一种调用形态，属于同一根因复发（铁律 5）。
- **相关观察：** `r08`（关联函数是借用形参、同名自由函数是 `own`）被裸名兜底误判为 `own`，运行结果碰巧正确（`pass ret=16`）。这说明裸名兜底在同名异源时会张冠李戴。

## 4. 撤回变异（`/tmp` 副本，测完已删）

| # | 变异 | 结果 |
| :-: | :-- | :-- |
| MR1 | `emitFn` 去掉函数体 `try/finally` 兜底弹帧（缺陷 C） | `x1` 变红：`jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序` ✅ |
| MR2 | `dropDetachedCells` 不挂镜像根（缺陷 B） | `v6` / `v1` 报 `GC_AUDIT_MISSED_ROOT`；实施方 `E20` 用例 `rework_b_v6_scope_exit.jn` 变红，`E18` 也变红 ✅ |
| MR3 | `gcAssignWrite` 等四处 `take` 后不摘临时根（缺陷 A 字段覆写形态） | `v4` stress 报 `STALE_COMPOSITE_NOT_CLEARED` ✅ |
| MR4 | `gc_roots.ts` 不登记未写 `own` 的消耗实参（缺陷 A） | `w1` / `r01` 报 `STALE_SLOT_NOT_NULLED`；实施方 `E20` 用例 `rework_a_w1.jn` 变红 ✅ |

新增的锁都有效。漏掉的只是 §3 这一种调用形态，测试和实现都没覆盖到。

## 5. 修法性质独立判定（返工部分）

| # | 修复 | 实施方自报 | 验收线判定 |
| :-: | :-- | :-- | :-- |
| 1 | 缺陷 A：`lower/` 计划新增 `ownConsumedArgExprs`，由 `resolveCallArgParamModes` 判定；`gen.ts` 按计划在进被调前移交、清槽；`jrt` 的 `gcAssignWrite` / `gcAssignInPlace` / `gcIndexSet` 在 `take` 后立即摘临时根 | 根本 | **字段覆写部分是根本**（在运行时原语单一入口处摘根）。**`own` 实参部分是补丁性质**：`resolveCallArgParamModes` 约 150 行，在 `lower/` 里按语法形状重新解析被调者，包括裸名兜底 `fnsByName`。这等于为调用解析另起一张平行表，复核轮已漏掉关联函数形态，同名异源时也会误判。这个判定应当出自同一个权威来源（检查器对调用点的解析结果）。 |
| 2 | 缺陷 B：`dropDetachedCells` 对每个脱离单元挂 `stack_temp` 镜像根，元素描述符经 `resolveCellGcType` / `resolveVecElemDesc` 解析（宿主复合根、`GcObj` 反向指针、`Box` / `Handle` / `Vec` 元素单元记录的描述符） | 根本 | **根本**：与覆写路径的机制 2 同口径，没有放宽审计、也没有把 `inFlightOwners` 算作影子根；泛型、嵌套、`heap` 内、`gc` 对象内各形态都通过 |
| 3 | 缺陷 C：带影子帧的函数、闭包、测试整体包 `try/finally`，用 `if (!sf.popped)` 兜底弹帧 | 根本 | **根本**：异常出口一律弹帧，正常路径顺序不变（`ensures` / `unwindTo` 之后才 `gcShadowPop`） |

## 6. 留出探针五维对照（复核轮新增格）

| 维度 | 探针 | 结果 |
| :-- | :-- | :-- |
| 1 本地 | `r01`～`r08`、`b01`～`b06`、`c01`、`c02` | 关联函数形态失败（§3），其余通过 |
| 2 成员导入 | `pkg2`：`import gl.{Mk}` 后 `Mk.build(new gc gl.Node …)` | ❌（§3 同根） |
| 3 模块限定 | `pkg2`：`gl.eat(new gc gl.Node …)` | ✅ |
| 4 同名异源 | `pkg2` 本地借用 `eat` 与 `gl.eat`（`own`）；`r07` / `r08` 关联函数与自由函数同名、模态相反 | 本地 `eat` 与 `gl.eat` 通过；`r07` ❌（关联函数漏判），`r08` 误判为 `own` 但结果正确 |
| 5 配对 `.jni`/`.jn` | `pair3`：`.jni` 测试区里故障后接下一个测试 | ✅ |

## 7. 范围外既有缺陷（已登记）

- **[`D331`](../ledger/compiler.md#d331)（新登记，号由 `ledger_seq` 领取）**：泛型 `struct` 字面量的字段初值写 `Vec.new()`（`rework/k01_generic_struct_vecnew.jn`），`check` 抛 `TyCoverageError` 内部崩溃。merge-base 基线同样崩溃，与本单根因独立，不计入本单 `soundness_defects`。可能与 `D282` 同族。

## 需留意事项（告知）

1. 复核轮唯一的阻塞项是 §3 关联函数 `own` 临时形态。默认档位下 `T.f(new gc …)` 这类被接受程序会以退出码 1 误判失败，基线通过。
2. 缺陷 B、C 的修法验收线判为根本，撤回变异都能被实施方新增的 `E20` / `E18` 锁抓到。
3. 新登记台账 `D331`（检查器 `TyCoverageError`，基线既有，范围外）。
4. `patch_census` T 列比首轮多 1（8 → 9），实测在 `lower/gc_roots.ts`，来自计划输出集合 `ownConsumedArgExprs`（契约字段，不算补丁）。`resolveCallArgParamModes` 的补丁性质（§5 第 1 条）不体现在 S 指标上：它按 `c.kind` 写的 `if` 链不在 S 的统计口径（`IfExpr` / `MatchExpr` 等 AST 形状）内。

## 流程摩擦

- 编排提示词要求长命令在前台跑完、不用后台任务，但工具对单条前台命令有 120 秒默认上限。验收线第一次跑 `exec_tests` 撤回变异时没显式加长超时，命令被工具自动转到后台（没有另启副本、等它结束后再继续）。之后改为显式传长超时，在前台重跑。
