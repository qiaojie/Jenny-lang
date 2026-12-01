# 第 2 轮返工复核报告：`T-20261201-s2-6-3-gen-integration`（`S2.6-3`，用户决策 Q1 选 A：结构性修复）

- **验收线：** `claude-acceptance`（2026-12-01，编排批次 `B-20261201-s2-6-3-gen-integration`）
- **验收对象：** `e927459e`（第 2 轮返工实现提交 `70db2107`，相对上一轮 `4395ec69` 改动 `core/ast.ts`、`verify/decl_check/{call_sig,check,context,operators,type_utils}.ts`、`verify/arena/arena_typing.ts`、`verify/gc/gc_typing.ts`、`backend/lower/gc_roots.ts` 与 `E20` / `E44` 测试）
- **基线副本：** `/tmp/jenny_orch_export_vus1ft`（merge-base `ef362225`，只读）
- **前序报告：** [首轮](./2026-12-01_s2_6_3_gen_integration_acceptance.md)、[第 1 轮复核](./2026-12-01_s2_6_3_gen_integration_acceptance_rework.md)；用户决策 `docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/decisions/T-20261201-s2-6-3-gen-integration_Q1.md`（选 A）
- **探针：** 首轮格 `…_probes/run_probes.sh`、第 1 轮复核格 `…_probes/rework/run_rework_probes.sh`、本轮新增格 [`…_probes/rework2/run_rework2_probes.sh`](./2026-12-01_s2_6_3_gen_integration_probes/rework2/run_rework2_probes.sh)
- **结论：** **已验收**。决策 Q1 要求的结构性修复已落实，缺陷 A / B / C 全部清零；`D330` 与 `T18` 已收口为已验收。上一轮登记的范围外既有缺陷 `D331` 仍开放（不阻塞本单）。

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 44/44（42 项复用 PREFLIGHT `45520b4a`，E16x 本次实跑 2795 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | S 66（-3）/ F 27（-1）/ T 9（+1）/ R 277 / W 125（-1）/ K 39 / G 10（+1），与上一轮相同 |
| `impact_scan` | 6804 个可比文件，预测外变化 0 |
| 新种子 `fuzz` | `696003003`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `E18` / `E20` / `E44` | 124 / 146 / 29 passed |
| `E23` / `E24` | 计数与起点逐位一致，审计缺陷 0；`E36` 时而推不出 4537，与前两轮相同 |

实施方任务日志 §10.2 报的 `E20` 146、`E44` 29、`E23` 544 / 0 / 0、`patch_census` 合计不变，都与事实块一致。

## 2. 决策 Q1 落实核对

| 决策要求 | 核对 |
| :-- | :-- |
| `own` 消耗判定改读检查器对调用点的解析结果 | ✅ 检查器的调用签名唯一入口 `sigOf` 在各分支（自由函数、模块限定函数、实例方法 `memberCallSig`、关联函数单候选 / 多候选、trait / dyn / bound / 类型集方法与关联函数、内建函数与方法、`gc` / 句柄 / arena 内建方法、函数值与闭包）返回 `paramModes`，`check.ts` 两处调用点经可回滚的 `effect` 通道 `putCallParamModes` 写进 `Inst.callParamModes`；`lower/gc_roots.ts` 只读 `e.inst?.callParamModes` |
| 去掉 `resolveCallArgParamModes` 与裸名兜底 | ✅ `git grep` `resolveCallArgParamModes` / `fnsByName` / `fnsByKey` / `findTraitMethodDecl` 在 `compiler/src` 中 0 命中；`gc_roots.ts` 净删约 160 行 |
| 补关联函数、跨模块、同名异源各一格 `E20` 锁 | ✅ `E20` 新增 1 个测试，含固有关联函数 `Sink.make` 与泛型关联函数 `GenSink.take_t`、同名异源 `r07` / `r08` 两个方向、真实 `Tapestry.toml` 多模块包（`gl.eat`、`Mk.build`、本地同名借用 `eat`）；`E44` 另加 `callParamModes` 与 `ownConsumedArgExprs` 的精确对照断言 |

`sigOf` 中只有元组变体构造的两处返回不带 `paramModes`（`call_sig.ts` 约 584 / 606 行）。变体构造没有被调函数，也没有 `own` 形参语义，载荷移交由 `gen.ts` `argOwned` 处理，不属漏判。

## 3. 探针复跑

| 探针组 | 结果 |
| :-- | :-- |
| 首轮 20 个单文件 × default / stress | 40/40 `pass`，返回值与基线 `--gc-audit=off` 一致；`pkg1`、`pair1`、`d01` 全 `pass`；`x1`～`x4` 与基线逐字一致；`n01` 生成代码逐字相同 |
| 第 1 轮复核 `rework/`（`r01`～`r08`、`b01`～`b04`、`b06` × 两档 + 基线） | 34 行 `pass` 全部通过，返回值与基线一致；**上轮失败的 `r06` / `r07` / `pkg2 assoc` 现在在 normal 与 stress 下都 `pass`**；`why.ts` 实测 `r06` 的 `ownConsumedArgExprs` 为 1；`pair3`、`c01`、`c02` 与基线一致 |
| 2b 旧探针 27 个 | 本轮未重放（上轮两档已全 `pass`；本轮改动只在检查器写注解与 `lower/` 读注解，2b 探针不涉及无名临时 `own` 实参） |

### 本轮新增留出探针（`rework2/`，针对“检查器注解覆盖面”对抗）

全部 `jenny check` 零诊断；default 与 stress 两档全 `pass`，返回值与基线 `off` 一致。

| # | 维度 | 探针 | 形态 | 返回值 |
| :-: | :-- | :-- | :-- | :-- |
| H20 | 1 本地 | `s01_typeparam_assoc` | 泛型约束上的关联函数 `T.make(new gc Node {…})`，两个 impl | 1006 |
| H21 | 1 本地 | `s02_gc_recv_method` | `gc Sink` / `heap Sink` 接收者自动解引用后调 `own` 形参方法 | 2312 |
| H22 | 1 本地 | `s03_default_method_self_call` | trait 默认方法体内 `self.eat(new gc …)`，两个 impl | 9023 |
| H23 | 1 本地 | `s04_generic_struct_assoc` | 泛型 `struct` 的关联函数，两个 `own` 实参 | 7 |
| H24 | 1 本地 | `s05_typeset_method` | 类型集 `<T: A \| B>` 分派方法 | 805 |
| H25 | 1 本地 | `s06_chain_in_arg` | 关联函数嵌套：`Sink.eat(Sink.mk(3), new gc …)` | 34 |
| H26 | 5 配对 | `pair4/pa.{jni,jn}` | `.jni` 蓝图声明、`.jn` 实现的关联函数，在 `.jni` 测试区以无名临时调用（结果带守卫） | `pass` |
| H27 | 2 / 3 / 4 | `--unchecked` CLI 路径 | `r06`、`r07`、`w1`、`s01`、`s03` 与 `pkg2` 的 `assoc` / `qual` / `loc`，不经 `jenny check`，靠生成器就地跑检查器写注解 | 全 `pass`（stress） |

## 4. 撤回变异（`/tmp` 副本，测完已删）

| # | 变异 | 结果 |
| :-: | :-- | :-- |
| MS1 | `check.ts` 两处不写 `callParamModes` | `r06` / `w1` / `s02` stress 报 `STALE_SLOT_NOT_NULLED`；实施方 `E20` 变红（`rework_a_w1.jn`），`E44` 变红（“`call_w1` 须在 `ownConsumedArgExprs` 登记 1 处”“关联函数 `SinkOwn.make` 须由检查器写入 `callParamModes=['own']`”） ✅ |
| MS2 | `operators.ts` `memberCallSig` 模态恒为 `null` | 方法调用 `s02` / `r01` 变红，关联函数 `r06` 不受影响（说明每种调用形态的模态都出自 `sigOf` 对应分支） ✅ |
| MS3 | `gc_roots.ts` 不读 `callParamModes` | `w1`、`s01` 变红 ✅ |

前两轮的 MA～MD、MR1～MR4 涉及的代码这轮没有改动，不重做。

## 5. 修法性质独立判定（全单汇总）

| # | 修复 | 判定 |
| :-: | :-- | :-- |
| 1 | `gen.ts` 接入共用降级层、删除 11 个旧方法、退役 `T18` | **根本**（唯一定义处在 `lower/`） |
| 2 | `run.ts` `D330` 驱动构参登记 | **根本** |
| 3 | `corpus` / `ref_exec` / `fuzz` 的 `GC_AUDIT_*` 分流纯函数 | **根本** |
| 4 | 缺陷 A：`own` 消耗判定改读检查器 `inst.callParamModes`；字段覆写由 `jrt` 在 `take` 后原位摘临时根 | **根本**（判定的唯一来源是检查器的调用签名入口 `sigOf`，平行解析已删除） |
| 5 | 缺陷 B：`dropDetachedCells` 镜像根 | **根本**（与覆写路径的机制 2 同口径） |
| 6 | 缺陷 C：带影子帧的执行单元整体包 `try/finally` 弹帧 | **根本** |
| 7 | `gc_typeinfo` / `lower/index.ts` / `jrt.ts` / `typeDicts` 接入期修正 | **根本**（见首轮报告 §6） |

本单没有新增 `// TEMP`；`T18` 已退役。`patch_census` 增量（T +1）来自 `gc_roots.ts` 的计划输出集合 `ownConsumedArgExprs`，属于计划契约字段，不是补丁。

## 6. 台账收尾

- `D330`：总览状态改为“已验收”，详情卡片状态轨迹追加“→ **已验收（根本，报告 2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md）**”。
- `T18`：临时措施表该行状态列末尾追加同一标记。
- `D331`（上一轮登记，基线既有，检查器 `TyCoverageError`）：仍开放，不计入本单。

## 需留意事项（告知）

1. `Inst` 新增检查器注解字段 `callParamModes`，由 `sigOf` 各分支返回、在 `check.ts` 写入。它在 `sigOf` 的返回类型里是**可选**的：以后给 `sigOf` 加新分支时如果忘了带 `paramModes`，类型检查不会报错，降级层会静默按“非 `own`”处理（失败开放）。建议后续把该字段改为必填（变体构造显式写空），或在降级层对 `CallExpr` 缺注解失败关闭；当前全部分支都已覆盖，本单不阻塞。
2. 范围外既有缺陷 `D331`（泛型 `struct` 字面量字段写 `Vec.new()` 时检查器崩溃）仍开放，待排期。
3. 本单把审计默认值翻成了 `"normal"`；三轮累计的留出探针目录（`…_probes/`、`rework/`、`rework2/`）可以作为以后 `gen.ts` / 运行时改动的回归对照。

## 流程摩擦

无。
