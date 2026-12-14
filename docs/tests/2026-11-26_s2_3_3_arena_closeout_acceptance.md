# S2.3-3 Arena 收口（并入 D261、G-39 / G-40）独立验收报告

- **任务**：`T-20261126-s2-3-3-arena-closeout`（批次 `B-20261126-s2-3-3-arena-closeout` 第 2 单）
- **验收线**：`claude-acceptance`，2026-11-26
- **验收对象**：`orch/T-20261126-s2-3-3-arena-closeout` @ `3f9d75e4`（merge-base `ad81ed1e`，改动 52 个文件）
- **基线对照副本**：merge-base 导出副本（只读）
- **结论**：**待用户裁定**（本单自身交付合格、健全性缺陷 0；但 G-39 落地时新增的两类静态 `E0202` 与现行规范明文不一致或规范未写，按铁律 1 需用户裁定后才能收尾）
- **留出探针**：[`2026-11-26_s2_3_3_arena_closeout_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/README.md)

---

## 1. 门禁实测（主控事实块，验收线直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 41/41（E16 规范语料 2213 条 run 2184/2184；E14 35 号 run 41/41、parse 30；E27 1206 组合 / E29 920 组合，码不符 0、异常 0；E34 被接受单元 capability 0、门禁内跳过 S3.4 31、缺归属 0；E36 写入冲突 0；E41 分歧 0；E16x 5 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `51 / 21 / 6 / 301 / 107（+1） / 38 / 9`，仅 W 列 +1 |
| `impact_scan` | 可比文件 5120 个，预测清单外变化 0 处 |
| 新种子 `fuzz` | 种子 `775151009`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

实施日志所报数字与事实块逐项一致：E27 1206、E29 920、E16 2213/2184、35 号 run 41/41 / parse 30、`skip_gate` S3.4 31 / 接受单元 capability 0、`regress` 41/41。`patch_census` W +1 对应 `E0221` 新增的一处 `skip("E0221", "capability", …)`，与日志解释吻合。实施期两个 `N=5000` 种子 `775151007` / `775151008` 已以 `phase: IMPLEMENTING` 登记在批次 `fuzz_seeds.json`，全局表未动（符合第 0 步核对补充 #2）；这两颗的计数验收线未重跑（编排模式不要求），以主控新种子 `775151009` 为准。

## 2. 撤回变异（全部在 `/tmp` 临时副本执行，测完删除）

| 编号 | 撤回点 | 实测结果 |
| :-: | :--- | :--- |
| V1 | `ownership_checker.ts` `placeWriteError` 的 G-39 放行分支条件改成恒假 | `spec_corpus --only`：E0106-P17/P18 转红（多 E0106），E0202-N100～N103、E0324-N14 转红（多 E0106）；14 条中 7 条失败 |
| V2 | `checkArg` 的 `mut` 实参 `arenaDomainLockHit` 防线改成恒不命中 | E0202-N102 转红（缺 E0202），其余 13 条不变 |
| V3 | `checkCallModes` 临时接收者的 Arena 域锁置空（保留句柄 guard 部分） | E0202-N100/N101/N102 转红（缺 E0202），句柄 N103 不变 |
| V4 | `E0221` 去掉 `heap dyn` / 含类型形参的局部豁免 | `skip_gate`：被接受单元 capability 0→1（`E0517-P2.jn:9`），门禁转红 |
| V5 | 35 号 `A15-N1` 期望码改为 `E0327` | `k0_axiom_examples`：run 40/41，A15-N1 失败 |
| V6 | `ref_exec.ts` `ARENA_CAPTURE_TAGS` 去掉 `LEAK` | `--neg-arena` 捕获 35→30，“其他违例”0→5（E0327-N1～N3、E0515-N50、A12-N1），退出码 0→1 |
| V7 | `soundness_matrix.ts` `deriveArenaRuleCode("g39_temp_lock")` 改为 `E0106` | E29：拒绝但码不符 0→4（`AR/g39/arena_temp_lock_own_a`、`arena_temp_lock_mut_a`、`slice_temp_lock_own_a`、`handle_temp_lock_own_o`）；注意 E29 对“码不符”只出文字、退出码仍为 0（现行设计，见告知第 5 条） |

各刀都精确命中被撤回的逻辑；实施方自报的 MUT-1～MUT-5 与本表互补，未发现“撤回仍全绿”的漏测。

## 3. 五维留出探针

| 编号 | 维度 | 本单结果 | 基线结果 | 判定 |
| :-: | :--- | :--- | :--- | :--- |
| H01 | 本地正例 | 接受；jrt `h01a` pass，断言 20 / 15 成立 | E0106 ×2 | ✅ G-39 放开 |
| H02 | 本地反例 ×6 | 临时接收者 + `own a` / `mut a`（字段后置、切片单元素、只读 `get()`）全部 E0202 | E0106 | ✅（见 §5 待裁定 ②） |
| H03 | 绑定对照 | `val g: Node = p.get_mut()?; g.sub.eat(own a)` 等 E0202 | E0106 + E0202 | ✅ 与临时形态同结论 |
| H04 | 嵌套实参 | `p.get_mut()?.bump(consume(own a))` / `relock(mut a)` 均 E0202 | E0106 | ✅（`mut a` 见 §5 ②） |
| H05 | 复制位 | `p.get()?.sub.reat(own a)` 接受、jrt pass（`classifyArenaGetRole` 判 copy_slot）；`get_mut` 版 E0202 | 接受 / E0106 | ✅ 与真值源一致 |
| H06 | 句柄临时接收者 | 弱柄 `h.get_mut()?.eat(own o)` 接受，jrt pass + 轻微事件（Deferred）；主柄只读 `o.get()?.reat(own o)` **E0202**；正例 jrt 取值 5 | 弱柄 E0106；主柄只读**接受** | ⚠️ 见 §5 ① |
| H07 | 弱柄绑定对照 | 接受，jrt Deferred 轻微事件 | 同 | ✅ |
| H08 | Arena 只读临时接收者 | `p.get()?.reat(own a)` **E0202**；`--unchecked` jrt pass | **接受**，jrt pass | 规范支持（next/04 §4.2 第②类只读借用入口持 KR + §4.2 “词法可判者编译期拒绝”），列告知 |
| H09 | G-40 / 别名 | `type AN = arena Node` 的 `is null`、弱柄 `match null`、`arena []T`、`arena str`、`some(x)` 共 5 处 E0345（带 `== null` 提示）；`== null` / `!= null` / `handle(own)? is null` 正例 jrt 取值 110 | E0345 ×5（无提示） | ✅ |
| H10 | 成员导入 / 模块限定 / `.jni`+`.jn` 配对 | `a.Node`、`import case.a.{Node}`、`type N = a.Node` 三种写法 + 蓝图声明的 `mut self`：临时 `own ar` E0202 ×3、只读 `arena N` 调 `get_mut` 仅 E0324（无级联 E0348）、`is null` E0345；正例 jrt pass 取值 106 | E0106 ×5、E0348 + E0324、E0345 | ✅ 五维一致 |
| H11 | 同名异源 | 用户类型 `Box.get_mut()` 链式 `mut self` 仍 E0106（另 E0351）；形参名 `get_mut: arena(mut) Node` 的 `get_mut.get_mut()?.bump()` 接受 | E0106 ×2 + E0351 | ✅ 按类型判白名单，不按名字 |
| H12 | D261 | `var r: Node = p.get()?; drop a` 接受（含闭包体内），jrt pass；`val r` / `var r = p.get_mut()?` / 切片 `var r: []Node = s.get()?` 仍 E0202 | 前两者 E0202；后三者 E0202 | ✅ |
| H13 | 绑定形态 `mut a` | `val g: Node = p.get_mut()?`（或 `p.get()?`）存活期间 `relock(mut a)` **E0202** | **接受**，jrt pass | ⚠️ 见 §5 ② |
| H14 | 视图形态 `mut a` | `val v: []Node = s.get()?` 存活期间 `relock(mut a)` **E0202** | **接受** | ⚠️ 见 §5 ② |

## 4. 修法性质独立判定

| 项 | 实施方自报 | 验收判定 | 依据 / 唯一定义处 |
| :--- | :--- | :--- | :--- |
| `gated` 清零 | 根本 | **根本** | `GATED_CTOR_OWNER` / `gatedOwnerOfHost` 去掉 arena；`E0221` 只在 `deferredIn(t)` 时记 gated，残余未知记 capability（V4 证明防线有效）。小瑕疵：`skip_audit.ts` 新增的 `exactGatedOwnerOfTypeExpr` 自带 9 个宿主名，没有复用 `predicates.ts` 的 `DEFERRED_HOSTS`（24 个），只影响 gated 跳过点的归属标签，census 路径上走不到兜底串，列告知 |
| D261 | 根本 | **根本** | 删掉 `checkBind` 的 `VarStmt` 特判，角色只由 `core/arena_access.ts` `classifyArenaGetRole` 决定；H12 五种形态与真值源一致 |
| G-39 放开 `get_mut()?.m(...)` | 根本 | **根本**（放开部分） | `placeWriteError` 按接收者类型（`arena(mut)` / `arena(mut) []T` 单元素 / 句柄）判白名单，非按语法名；H10、H11 证明走决议类型 |
| G-39 临时接收者调用期锁 + `mut` 实参域锁 | 根本 | **实现是根本做法，但规则口径待裁定** | 见 §5：句柄侧与 next/05 §3.5 第 6 条、core/02 §4.3 第 1 条明文冲突；Arena 侧 `mut` 交出规范未写 |
| G-40 | 根本 | **根本**（行为不变，只补规范与提示） | `decl_check/patterns.ts` 唯一判定点 |
| `call_sig.ts` 合成签名 | 根本 | **根本** | 只在 E0324/E0323 已报后合成返回签名，消除级联 E0348（H10 实测） |
| 矩阵 / fuzz / 35 号 / 反例归类 | 根本 | **根本** | 集中推导函数 `deriveArena*`；V5～V7 可撤回 |

## 5. 待用户裁定（阻塞收尾）

G-39 落地时，按第 0 步核对补充 #1（由验收线提出）给临时接收者加了“调用期锁”，并在 `checkArg` 的 `mut` 实参处加了 Arena 域锁检查。这带来两类基线接受、本单改为 `E0202` 的写法，`impact_scan` 看不到（语料与库里没有这种写法），但它们是新的静态规则：

1. **句柄临时 guard 加了主柄位置锁，与现行规范明文冲突。** 规范 [next/05 §3.5 第 6 条](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)（“不拦截，走 §2.2”）与 [core/02 §4.3 第 1 条](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)明写：`mut` 传递与“没有绑定的 guard（临时 guard、经弱柄取的 guard……）不加锁，走运行期 `Deferred`”。本单后，`o.get_mut()?.eat(own o)`（语料 E0202-N103）和 `o.get()?.reat(own o)`（H06，基线接受，本单新拒）都报 `E0202`。`--unchecked` 实测 jrt 两者都是 pass + 1 条轻微事件（Deferred），没有内存后果。本单回填的 core/02 §3.5 只写了“调用期持借用锁并在出口释放”，没有同步改 §4.3 第 1 条和 next/05 §3.5 第 6 条，规范卷内现在前后不一致。第 0 步核对补充 #1 写明“如果规范口径不同就停下报 NEED_HUMAN”，实施线没有停。
2. **Arena 派生借用存活期间以 `mut` 交出所属 `BumpArena` 报 `E0202`，规范没写。** next/04 §4.2“词法可判者编译期拒绝”只列“重绑定 / `drop` / 覆写”；`mut` 交出不在其中，而句柄的同类规则明确“`mut` 传递不拦截”。新检查放在通用的 `checkArg` 上，所以不只临时接收者（E0202-N102），绑定形态 `val g = p.get_mut()?` / `val g = p.get()?`（H13）和切片视图 `val v = s.get()?`（H14）存活时调用 `f(mut a)` 也从“基线接受”变成 `E0202`。jrt 实测基线这些写法 pass（域延迟释放，派生借用读到的仍是有效内存）。
3. Arena 侧临时接收者 + `own a` / `drop`（E0202-N100/N101、H02、H08）有规范依据（next/04 §4.2 第②类只读借用入口与第 1 类 `mut self` 接收者在调用期持 KR，同函数可判的销毁报 `E0202`），**不在待裁定范围**。

两类都比规范更严，不是健全性缺陷（`metrics.soundness_defects = 0`），但属于“规范没写或与规范明文冲突的写法”，按铁律 1 不能由验收线或实施线择一。

## 6. 台账与提案状态核对

- `compiler.md` D261：总览“已排单 → 待验收”，详情卡片状态轨迹末尾追加“→ **已修，待独立验收**”，只追加 ✅。
- `spec_gap_ledger.md` G-39 / G-40：新增两行，状态“已回填并落地，待独立验收” ✅；表尾编号说明由“从 G-38 起编”改为“从 G-41 起编（经 `ledger_seq.ts` 取号）”，是编号说明的更新，不是状态轨迹。
- P-35 卷首、提案总表 P-35 行、2B′ 对账表 P-07 §3.3 / §3.4 / P-21 乙三行：已追加“实现完成（`S2.3-0`～`S2.3-3`），待独立验收” ✅。
- 本报告结论为“待用户裁定”，**未追加“已验收”**（D261、G-39、G-40、P-35 等均未动）。

## 需留意事项（告知）

1. **（待裁定，阻塞）** 句柄临时 guard 主柄位置锁与 next/05 §3.5 第 6 条、core/02 §4.3 第 1 条冲突；Arena `mut` 交出 `BumpArena` 的 `E0202` 规范未写且波及绑定与视图形态（详见 §5）。
2. **Arena 只读临时接收者 `p.get()?.m(own a)` 由基线接受改为 `E0202`**（H08），有规范依据（next/04 §4.2），属顺带收紧；语料与库零命中，`impact_scan` 看不到。
3. **新增拒绝没有语料覆盖时 `impact_scan` 看不到**：本单的新增 `E0202`（§5 ①②与上条）在全仓 `.jn` / `.jni` 中零命中，所以 `impact_scan` 预测清单外变化为 0；判断这类收紧要靠留出探针。
4. `skip_audit.ts` `exactGatedOwnerOfTypeExpr` 的宿主名单（9 个）与 `predicates.ts` `DEFERRED_HOSTS`（24 个）各写一份，只影响 gated 跳过点的归属标签（如 `OsMutex`、`Sender` 会落到兜底“S2.4–S4.1”）；被 E0109 门禁拦下的单元不进检查器，census 现状不受影响。建议后续复用 `DEFERRED_HOSTS` / `deferredOwnerIn`。
5. E27～E29 的“拒绝但码不符”只出文字、不影响退出码（现行设计），V7 撤回期望推导后 `regress` 仍会全绿，只能从输出里看到“码不符 4”。
6. 反例运行级验证把 `LEAK` 列为新的捕获类别（5 条），扩展了交接单列出的捕获口径；V6 证明它被计入并锁住。

## 流程摩擦

1. 第 0 步核对补充（验收线写、编排器追加进交接单）可以直接规定语义要求而不走用户裁定：补充 #1 要求临时接收者的 `own a` / `mut a` 与“绑定形态同一结论（E0202）”，但前提有误——绑定形态的 `mut a` 基线本来是接受的，句柄临时 guard 的规范明文是不加锁。补充里写了“口径不同就报 NEED_HUMAN”，实施线没有触发，规则就落进了代码和语料。处理：验收阶段按铁律 1 挂起请用户裁定。

## 结论

**待用户裁定。** 本单的 gated 清零、D261、G-39 放开部分、G-40、矩阵扩格、fuzz 算子、35 号翻转、反例全量归类都通过了独立核对（7 刀撤回变异全部命中，14 组留出探针在五个维度上结论一致，健全性缺陷 0）。阻塞项只有 §5 的两条规则口径，需用户在“对齐现行规范（撤掉句柄临时锁与 `mut` 交出检查）”和“采纳更严规则并回填规范”之间选择。
