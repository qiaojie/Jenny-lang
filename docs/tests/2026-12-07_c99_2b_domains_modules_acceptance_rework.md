# C99-2b 返工复核报告（`T-20261207-c99-2b-domains-modules`，第 1 次返工复核）

- **验收方**：`claude-acceptance`（2026-12-07）
- **验收对象**：`a116d59c`（返工代码提交 `db6a4236`、日志提交 `67889e35`；验收 worktree 起点 `bd623211` 只多登记 fuzz 种子）。相对 merge-base `996afaff` 改动 73 个文件；相对上一轮验收提交 `d41441aa` 增量 46 个文件
- **基线副本**：`/tmp/jenny_orch_export_LOBFth`（merge-base，只读）
- **首轮报告**：[`2026-12-07_c99_2b_domains_modules_acceptance.md`](./2026-12-07_c99_2b_domains_modules_acceptance.md)
- **留出探针**：[`2026-12-07_c99_2b_domains_modules_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)，本轮新增 `RW01`～`RW04`，追加在同一目录
- **结论**：**退回返工**。R1～R4 都已落实并锁住；本轮新发现一处本单范围内的 GC 缺陷：影子栈死槽没有置 `NULL`，压力审计报悬垂根

---

## 1. 门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 49/49（复用 PREFLIGHT `db6a4236`；`E16x --full` 本次实跑，3193 × 5 遍 + CLI 16 条差异 0，79.5 s） |
| `--catalog` | 一致 |
| `patch_census` | 合计 `S=78 F=29 T=5 R=243 W=121 K=47 G=12`，与首轮及基线相同，增量 0 |
| `impact_scan` | 8532 个可比文件，预测外变化 0（本轮改了检查器 `decl_check` 四个文件，仍为 0） |
| 新种子 fuzz | `257757003`：健全性缺陷 0/0，GC 审计缺陷 0，R5b 0；`--gc-fault` `257757004`：同为 0 |
| `formal_check` | 未触发 |

验收线复跑 `node compiler/tests/c99/domains_modules_tests.ts`：**10/10 通过，33.4 s**。

## 2. 首轮必改项逐条复核

| 项 | 落实情况 | 复核实测 | 判定 |
| :-- | :-- | :-- | :-- |
| R1 跨模块 `enum` | 检查器 `decl_index.ts` 给 `VariantInfo` 补 `ownerDeclKey`，并新增唯一合成点 `variantOwnerTypeName`；`synth.ts`、`check.ts`、`call_sig.ts` 五处变体定型改走这个合成点；`mono.ts`、`context.ts` 透传 `declKey`；`emit_expr.ts` 的三处变体构造在结果类型缺 `declKey` 时取表达式头部的 `declKey` 兜底；`D07` 新增跨模块记录、元组、单元变体构造与 `match` 用例 | `H03`、`H04` 由基线 `C_COMPILE_FAILED` 变为 C99 通过（`live_allocs=0`），jrt 同样通过；新探针 `RW02`（`m1.E`、`m2.E`、本地 `E` 同名异源）C99 与 jrt 都通过 | **已修，根本** |
| R2 函数级 `new stack` 回拨锁 | `D01` 新增 10 万次普通调用、2 万次早退、2 万次 `?` 传播 | 实施方报 MA 变红（`OUT_OF_MEMORY`），与首轮验收线 MA 的现象一致 | **已锁** |
| R3 复合根中途回收锁 | `D04` 覆盖五类复合根，`drop` 直接引用后分配超过 64 次触发后备回收；同时修了三处真实缺陷（见 §3） | 验收线复砍 MD（复合根登记整体跳过）：`D04` 变红 | **已锁** |
| R4 `D10` 撞名段前置校验 | 先走 `prepareCheckedCoreProgram`，确认零诊断后再执行 | 代码已核对 | **已改** |

`variantOwnerTypeName` 与 `U(f, name)` 的身份等价性已核对：`U` 的定义就是 `unameOfKey(declKeyOfDecl(modKeyOf(f), name))`，`un` 的取值没变。prelude 内建名不带 `:`，所以 `ownerDeclKey` 为空，内建错误族不受影响。

### 2.1 R1 的两条身份来源互为冗余（撤回变异实测）

| 撤回 | 新套件 | `H04`、`RW02` |
| :-- | :-- | :-- |
| 只撤回检查器 `variantOwnerTypeName` 写 `declKey` | 10/10 仍通过 | 仍通过 |
| 只撤回 `emit_expr.ts` 三处后端兜底 | 10/10 仍通过 | 仍通过 |
| 两处同时撤回 | `D07` 变红（`C_COMPILE_FAILED`） | — |

整体修复已被锁住。但同一身份信息现在有两个来源：检查器写进 `e.ty` 的 `declKey`，以及后端从表达式头部补的 `declKey`。任一边退化，测试都抓不到。按铁律 2“单一真值源”，后端兜底应改为失败关闭断言，见返工项 RR2。

## 3. 返工轮连带修复的修法性质

| 修复 | 位置 | 判定 | 依据与复核 |
| :-- | :-- | :-- | :-- |
| `consumeValOwnership`：非临时槽的共享值进入拥有位置时，按 `sharedValueType` 判断后 retain / clone | `emit_expr.ts` | 根本 | 判定改为调用 `sema/predicates.ts` 的 `sharedValueType`，不另立规则。验收线探针 `RW04`（`String`、`gc` 从字段、下标、形参、元组、可空值拷贝进 `val`、构造、元组和 `Vec`）在 ASan/UBSan 与 `--rt-audit=alloc` 下通过，`live_allocs=0`，jrt 一致 |
| `ownTempVal` 给临时槽登记 `JN_GC_HOST_STACK_TEMP` 复合根，被拿走所有权时同步摘链 | `emit_expr.ts`、`emit_gc.ts` | 根本 | RT-Vol.4 §5 要求覆盖跨安全点的无名临时值 |
| `gc fn` 闭包环境与非结构体 GC 宿主的 `drop_fn` 回落到 `nativeTeardownWrap` | `emit_gc.ts` | 根本 | 修的是引用计数归零的正常销毁路径漏析构 |
| `emitFieldExpr` 静态类型头先排除被同名局部遮蔽的情况 | `emit_expr.ts` | 根本 | 维度 4（局部遮蔽）的防线 |

新增 `TEMP(`：无。

## 4. 本轮新发现：影子栈死槽没有置 `NULL`（本单范围内）

**规范**：RT-Vol.4 §3.1 第 1 条要求，`Moved` 的死槽和离开词法生命期的槽位，不晚于其后第一个分配安全点置 `NULL`。§5 要求 C99 代码生成器消费 `FnShadowPlan` 中“首个安全点前死槽置 NULL 指令”。交接单 §3.1 第 4 条、§3.4 也要求“安全点前死槽置 NULL”与“`--gc-audit=stress` 四项安全点审计 0 违例”。设计卡 §2.2 D 的映射表写明“按 `nullifyPoints` 与 `ownConsumedArgExprs` 在安全点前死槽置 `NULL`”。

**实测**（`RW01_shadow_dead_slot/`，`run --backend=c99 --all --gc-audit=stress`）：

| 探针 | 形态 | C99 | jrt 同档位 |
| :-- | :-- | :-- | :-- |
| `s_block.jn` | 内层 `if` 块里的 `gc` 局部，块结束后再分配 | `GC_AUDIT_DANGLING_ROOT` | 通过 |
| `s_move.jn` | `sink(own t)` 移交给被调后再分配 | `GC_AUDIT_DANGLING_ROOT` | 通过 |
| `s_loop.jn`、`r06.jn`、`r07.jn` | 循环体里的 `gc` 局部，进入下一轮后分配 | `GC_AUDIT_DANGLING_ROOT` | 通过 |
| `s_drop.jn`、`s_reassign.jn`、`s_call.jn` | 显式 `drop`、覆写、跨函数 | 通过 | 通过 |

上一轮验收提交 `d41441aa` 上同样复现（首轮验收线漏查）。基线不支持 C99 `gc`，所以这是本单引入的缺陷。

**根因**：`compiler/src/backend/lower/gc_roots.ts` 的 `FnShadowPlan.nullifyPoints`（原因分 `own_move` / `overwrite` / `explicit_drop`）在 `compiler/src/backend/c99/` 里**没有任何消费点**（全目录检索无引用）。词法作用域退出时，`gc` 局部析构后也没有清掉对应的影子槽。

**影响**：普通模式下，被释放的对象留着 DEAD 头延迟回收，标记回调会跳过 DEAD 头，所以 ASan 与 `--rt-audit=alloc` 都没有观测到内存违例。但这违反了运行时契约：一旦分配失败触发 `__jn_gc_drain_pending_free`，之后的回收标记会读已经 `free` 的头，变成真实 UAF。D04 自带的 `churn_gc` 写了 `t.next = t`，对象成环不会立即释放，正好绕开了这个场景，所以门禁没抓到。

**计数口径**：只观测到 GC 审计违例，没有观测到内存或类型违例，按审计缺陷处理，不计入 `soundness_defects`。它在本单范围内，必须修。

## 5. 新增留出探针小结

| 编号 | 结论 |
| :-- | :-- |
| RW01 | 见 §4，返工项 RR1 |
| RW02 | 跨模块同名异源枚举 C99 与 jrt 都通过 |
| RW03 | 泛型枚举 `Op<T>` 的具体实例在 C99 下 `LAYOUT_UNRESOLVED`，单模块即复现，基线同样 → 新登记 **`D401`**（能力缺口） |
| RW04 | 共享值拷贝进拥有位置正确，零泄漏 |

## 6. 五项强制核查

1. **实测核对**：实施方报的 regress 49/49、`patch_census` 增量 0、`impact_scan` 0、新套件 10/10，与主控事实块、验收线复跑一致；MD、MA 的变红现象与验收线实测一致。
2. **修法性质**：见 §2、§3。R1 整体是根本修法，但两条身份来源冗余（RR2）。
3. **台账**：实施方本轮没有改台账。验收线新增 `D401`（总览行加详情卡片）；`D399`、`D400` 仍开放。结论为退回，`D79`/`D138` 不追加“已验收”。
4. **健全性**：fuzz 与 E23/E24/E27–E29 为 0；`soundness_defects = 0`。§4 是本单范围内的 GC 审计缺陷，必须修。
5. **前置校验**：`D10` 已补；新增 `D01`/`D04`/`D07` 正例都经 `checkAndBuildRun` 前置 `check`。

## 7. 必改清单（第 2 次返工）

- **RR1（local_fix）**：C99 消费 `lowerModuleGc()` 产出的 `FnShadowPlan.nullifyPoints`（`own_move` / `overwrite` / `explicit_drop`）以及 `ownConsumedArgExprs`，在下一个分配安全点之前把对应影子槽置 `NULL`；词法作用域退出（内层块结束、每轮循环结束，含 `continue`/`break`）析构 `gc` 局部之后，同步清掉其影子槽，次序按 RT-Vol.4 §5“先 drop 再摘除”。不要在后端另做存活分析。把 `RW01_shadow_dead_slot/` 的 `s_block`、`s_move`、`s_loop`、`r06`、`r07` 纳入 `D04` 的 `--gc-audit=stress` 用例。撤回置 `NULL` 后用例应报 `GC_AUDIT_DANGLING_ROOT` 变红。
- **RR2（local_fix，小项）**：`emit_expr.ts` 里三处“结果类型缺 `declKey` 时取头部 `declKey`”的兜底（记录变体构造、元组变体构造、无载荷变体），改为失败关闭断言：用户枚举的结果类型缺 `declKey` 时抛 `C99CodegenError`。这样只保留检查器 `variantOwnerTypeName` 一个身份来源，撤回它后 `D07` 应能单独变红。

## 8. 需留意事项（告知）

1. **新登记 `D401`**（⚪ 能力缺口，基线既有）：C99 下泛型枚举的具体实例 `LAYOUT_UNRESOLVED`。与 `D400`（泛型自由函数收泛型结构体）同属 C99 泛型用户类型缺口，建议并单，在 `C99-3` 准出前处理。
2. **`D399`、`D400` 仍开放**，本轮没有变化。
3. **本轮改了检查器**（`verify/decl_check` 四个文件）：变体构造的类型现在带声明身份键。`impact_scan` 预测外变化 0、E16x 差异 0、fuzz 0，语义上没有变化。
4. **覆盖面提醒**：GC 压力审计目前只在 D04 的成环场景下跑过。非成环对象立即释放的场景由 RR1 补齐。

## 9. 流程摩擦

无。
