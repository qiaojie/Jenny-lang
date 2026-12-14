# D258 配对 `impl` 关联类型绑定 `E0114` 独立验收报告

- **任务：** [`T-20261125-d258-paired-assoc-binding`](../handoff/T-20261125-d258-paired-assoc-binding.md)（批次 `B-20261125-s2-wave1b` 第 2 单）
- **验收线：** `claude-acceptance`，2026-11-25
- **验收对象：** `orch/T-20261125-d258-paired-assoc-binding` @ `8044e0a8`（实现提交 `10241205`），对照 merge-base `d762e24b`
- **结论：** **退回返工**（本单引入 2 格近邻正例误拒，根因清晰、局部可修；健全性缺陷 0）
- **留出探针：** [`2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs)

---

## 1. 主控实测事实（编排器代跑，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 40/40 通过（E16 规范语料 2107 条，run 2078/2078；E23 / E24 健全性缺陷 0 / 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `51 / 21 / 6 / 302 / 106 / 38 / 9`，与实施方自报一致，对起点 7 列全 `+0` |
| `impact_scan` | 可比文件 4777 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `258726000`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |

## 2. 用户裁定补记

- 2026-11-25 决策 Q1 选 **A**：确认规范澄清稿，同意把省略 `pub` / `pkg` 的 trait `impl` 方法纳入签名比较（[决策单](../orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d258-paired-assoc-binding_Q1.md)）。交接单“人工决策记录（Q1）”已写入。
- 规范落地核对：surface/02 §1 L23 追加“`Self` / `Self.Name` 按本 `impl` 目标与绑定展开后比较；trait `impl` 中省略 `pub`/`pkg` 的方法同样参与比较”，§1 新增“`impl` 关联类型绑定”子项；next/08 `E0114` 行补“配对 `impl` 的关联类型绑定”。三处与第 0 步澄清稿（任务日志 §6.5）逐字一致，未改其他条款，未新增诊断码。

## 3. 改动审阅与修法性质

只改了一个编译器文件 `compiler/src/frontend/blueprint_signature.ts`（另有 19 条语料、两卷规范、台账、日志）。逐项判断：

| 改动 | 修法性质 | 审阅意见 |
| :--- | :--- | :--- |
| 第 `1a` 节：按 `implKeyOf` 配对比较两侧 `AssocTypeBinding`，在 `.jn` 的 `impl` 处报 `E0114`；`.jn` 省略绑定不报（交给 `E0511`） | 根本 | 读的是未合并的 `.jni` / `.jn` 原始 AST，在 `resolveAssocBinding` 去重之前，不会被去重掩盖；`mergePairedAst` 与 `resolveAssocBinding` 未动 |
| `ser()` 统一展开 `Self` / `Self.Name`（带环路保护） | 根本 | 唯一序列化入口，复合类型递归自动继承，无按外层形状特判 |
| 第 `1` 节放行 trait `impl` 无 `pub` 方法进 `fnDiffs` | 根本（用户 Q1-A） | 见 §4.2：放行后暴露了 `ser()` 对具体投影 `Host.Name` 不归一的问题，造成新误拒 |
| `ser()` 具体投影保留尾段（`Holder.Item` 不再塌缩为 `Holder`） | 根本 | 修掉了基线漏报（`E0114-N33`）；但只做“字面保真”，没有按 next/01 §1.1 归一，是 §4.2 误拒的直接原因 |
| `ser()` 抽象形参投影首段按位置归一（`T.Item` ↔ `U.Item`） | 根本 | 正确 |
| `envOf` 对 `.jn` 省略的绑定名回退 `.jni` 绑定 | 根本 | 只在 `.jn` 缺该名时回退，`.jn` 写了就不回退，防止在 `E0511` 外叠报；正确 |

未发现临时补丁、平行表或模块级新状态；`patch_census` 7 列全 `+0` 与此一致。

## 4. 五维留出探针

26 条，脚本见上。每条写进临时目录跑 `jenny check`，正例再跑 `jenny run --fn` 真执行。

### 4.1 汇总

| 副本 | 符合 | 不符 |
| :--- | :--- | :--- |
| 验收对象 `8044e0a8` | **21** | **5**（`L01`、`L02` 本单引入；`L14`、`L15`、`X02` 基线既有） |
| 基线 `d762e24b` | 8 | 18 |

### 4.2 本单引入：同一 `impl` 内 `Holder.Item` 与 `str` / `Self.Item` 混写被误报 `E0114`

| 探针 | 写法（两侧绑定都是 `type Item = str`） | 规范期望 | 基线 | 验收对象 |
| :--- | :--- | :--- | :--- | :--- |
| `L01_conc_proj_vs_conc_ok` | `.jni` `fn get(self) -> Holder.Item`；`.jn` `fn get(self) -> str` | 零诊断 | 零诊断，`run` 通过 | **`E0114`（误拒）** |
| `L02_self_proj_vs_conc_proj_ok` | `.jni` `fn get(self) -> Self.Item`；`.jn` `fn get(self) -> Holder.Item` | 零诊断 | 零诊断，`run` 通过 | **`E0114`（误拒）** |
| `L14_pub_self_proj_vs_conc_proj_ok` | 同 `L02`，方法写 `pub` | 零诊断 | `E0114`（基线既有误报） | `E0114` |

- **规范依据：** next/01 §1.1 第 3 条：`ConcreteT.Name`（及 `impl` 内的 `Self.Name`）归一为绑定的具体类型；surface/02 §1 按“展开别名后解析到的类型身份”比较。在 `impl Gt for Holder` 内，`Holder.Item` 就是 `Self.Item`，也就是 `str`。交接单“近邻正例锁定”要求“`Self.Item` 与具体类型混写但解析一致的写法零诊断”，完成标准 2 要求“近邻正例零误拒”。
- **为什么算本单引入：** 基线不比较无 `pub` 的 trait `impl` 方法，所以 `L01` / `L02` 能通过且运行正确。本单按 Q1-A 把它们纳入比较，但 `ser()` 对具体投影只做字面保真（`@case:Holder.Item`），不按绑定归一，于是以前合法、能运行的程序现在被拒。全仓 4777 个文件里恰好没有这种写法，所以 `impact_scan` 没有发现。
- **根因与修法方向（局部）：** `ser()` 的具体投影分支里，如果宿主规范化后等于 `env.selfType`（宿主就是本 `impl` 的 `Self`），而且尾段首名在 `env.selfAssoc` 里，就和 `Self.Name` 走同一条展开路径。验收线在 `/tmp` 临时副本上试了约 8 行的原型：`L01` / `L02` / `L14` 变为零诊断且 `run` 通过，`E0114` / `E0511` 语料仍是 61/61，其他探针结论不变。原型已删除，没有回写。实施方应把它和 `Self.Name` 分支合成一个入口，不要另外复制一份逻辑。
- **性质：** 误拒（完整性回退），不是健全性缺陷，不放行错误程序。

### 4.3 基线既有、范围外（已登记台账）

| 探针 | 现象 | 处置 |
| :--- | :--- | :--- |
| `L15_free_fn_conc_proj_vs_conc` | 自由函数 `.jni` `-> Holder.Item` vs `.jn` `-> str` 误报 `E0114`（宿主不是当前 `impl` 的 `Self`，需要跨 `impl` 查绑定归一）；基线同样误报 | 新登记 **`D265`**（Minor，误拒，开放） |
| `X02_jn_writes_extra_binding_name` | `.jn` 的 `impl` 写 trait 没声明的关联类型 `type Extra = i64`，零诊断；单文件写法和基线都一样。规范 next/01 §1.1 没说多写的绑定算不算错 | 新登记规范缺口 **`G-38`**（待裁定） |

`L11_generic_trait_both_ok`：同一 trait 头、同一目标的两个 `impl`（`Gt<i64>` / `Gt<bool>` for `Holder`）报 `E0317`，符合 next/01 §1.5 IT-4(b)，与本单无关，已按规范把期望改为 `E0317`。

### 4.4 修复格（基线漏报，验收对象已报）

本地：`L03`（`str?` vs `str`）、`L04`（`Vec<i64>` vs `Vec<str>`，不引用 `Item` 的方法）、`L05`（`impl<A,B>` 绑定 `A` vs `impl<X,Y>` 绑定 `Y`）、`L07`（无 `pub` 方法形参 `Self.Item` vs `i64`）、`L08`（`.jni` 省略绑定、`.jn` 写）、`L09`（固有 `impl` 与 trait `impl` 并存）、`L10`、`L13`（无 `pub` trait 方法形参模态）；成员导入：`M02`；模块限定：`Q01`（`.jni` `impl t.Gt` vs `.jn` 成员导入 `Gt`）、`Q02`（跨模块使用方 check 报 `E0114`）；同名异源：`S01`（本模块 `Foo` vs `d.Foo`）、`S02`（关联类型名与本模块 struct 同名）、`S03`（两 trait 同名 `Item` 交叉错配）；配对入口：`X01`（直接 check `dep.jni`）。近邻正例 `L06`、`L12`、`M01`、`M03` 零诊断且 `run` 通过；`X03`（两侧 `type A = Self.A` 环）失败关闭，不崩溃。

## 5. 撤回变异（临时副本，测完删除）

| 变异 | 结果 | 与实施方自报 |
| :--- | :--- | :--- |
| M1 撤掉第 `1a` 节绑定比较（`bt !== mt` 恒假） | `spec_corpus --only=E0114,E0511` 58/61：`E0114-N25`、`N30`、`N34` 缺 `E0114` | 一致 |
| M2 撤掉 `ser()` 的 `Self` / `Self.Name` 展开 | 55/61：`E0114-P11`～`P15`、`P17` 多 `E0114` | 一致 |

M3、M4 采信实施方提交态数字，未复跑（M1、M2 复跑与自报逐条吻合）。

## 6. 实施方数字核对

- `patch_census`、`regress` 40/40、fuzz 健全性 0/0 与主控事实一致。
- 先红 17/19、修复后 61/61：验收线在临时副本复跑修复后 61/61。
- 台账 `D258` 状态列只在末尾追加，没有改写既有内容；`D263`、`D264` 为新增行。

## 7. 返工条目

1. `ser()` 具体投影分支：宿主规范化后等于本 `impl` 的 `selfType` 时，尾段首名按 `env.selfAssoc` 展开（和 `Self.Name` 分支共用一个入口，带同样的环路保护）；`L01`、`L02`、`L14` 改为零诊断。
2. 加配对目录正例语料锁住 `L01`、`L02`、`L14` 三种写法（无 `pub` / `pub`，返回位和形参位至少各一处），并跑 `jrt` 真执行；补一刀撤回变异证明新语料能变红。
3. `E0114-N33`（自由函数 `Holder.Item` vs `Holder`）结论必须不变；`D265`（自由函数 / 其他 `impl` 宿主的归一）不在本轮范围内，不要顺手做。
4. 复跑 `regress --full`、`--catalog`、`impact_scan`（预测清单应仍只有 `e07_trait_impl_method_sig` 两个文件），并更新任务日志 §8。

## 需留意事项（告知）

1. 新登记 **`D265`**（`docs/ledger/compiler.md`，Minor，误拒，基线既有）：自由函数或其他 `impl` 宿主的具体投影 `Holder.Item` 不按绑定归一，配对比较误报 `E0114`。
2. 新登记 **`G-38`**（`docs/ledger/spec_gap_ledger.md`，待裁定）：`impl` 里写 trait 未声明的关联类型绑定，规范没有规定，编译器零诊断。
3. `impact_scan` 全仓 0 处预测外变化，但 `L01` / `L02` 这种写法全仓恰好没有，所以影响面扫描看不出这次回退；以后放宽比较范围的改动要另配同一 `impl` 内具体投影混写的探针。
4. 本轮结论为退回返工，`D258` 状态列不追加“已验收”。

## 流程摩擦

无。
