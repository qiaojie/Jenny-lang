# D258 配对 `impl` 关联类型绑定 `E0114` 返工复核报告

- **任务：** [`T-20261125-d258-paired-assoc-binding`](../handoff/T-20261125-d258-paired-assoc-binding.md)（批次 `B-20261125-s2-wave1b` 第 2 单）
- **验收线：** `claude-acceptance`，2026-11-25
- **复核对象：** `orch/T-20261125-d258-paired-assoc-binding` @ `bad27194`（返工实现 `87fa839b`），对照 merge-base `d762e24b`；上一轮报告 [2026-11-25_d258_paired_assoc_binding_acceptance.md](./2026-11-25_d258_paired_assoc_binding_acceptance.md)
- **结论：** **已验收**（根本解决；健全性缺陷 0；另登记 1 条基线既有范围外条目 `D266`）
- **探针：** 首轮留出探针 [`run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs)（26 条）；本轮对抗探针 [`run_probes_rework.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes_rework.mjs)（9 条）

---

## 1. 主控实测事实（直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 40/40 通过（E16 规范语料 2110 条，run 2081/2081；E23 / E24 健全性缺陷 0 / 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `51 / 21 / 6 / 302 / 106 / 38 / 9`，对起点 7 列全 `+0` |
| `impact_scan` | 可比文件 4777 个，预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `258726001`，健全性缺陷 0（内存）/ 0（类型），R5b 0 |

用户裁定补记：2026-11-25 决策 Q1 选 A（确认规范澄清稿，同意把省略 `pub`/`pkg` 的 trait `impl` 方法纳入签名比较），首轮已核对规范落地与澄清稿逐字一致，本轮规范无变化。

## 2. 返工改动审阅

增量只动了 `compiler/src/frontend/blueprint_signature.ts` 的 `ser()`，另加 3 条语料（`E0114-P18`～`P20`）和文档。

| 改动 | 修法性质 | 意见 |
| :--- | :--- | :--- |
| 把 `Self.Name` 的展开抽成共用入口 `expandSelfAssoc(tailStart)`；`Self.Name` 和“宿主规范化后等于本 `impl` 的 `selfType`”的具体投影都走这个入口，共用同一套 `seen` 环路保护 | 根本 | 按首轮返工条目 1 落地，没有复制逻辑，也没有按语法形状特判；宿主经别名（`R05`）、模块限定（`R06`）规范化后仍能命中 |
| `finishHost(base)`：宿主不是本 `impl` 的 `Self` 时，仍保留字面尾段 | 根本 | `E0114-N33` 结论不变；`D265`（自由函数 / 其他 `impl` 宿主）没有顺手做，符合返工条目 3 |
| `E0114-P18`～`P20` 配对目录正例（无 `pub` / `pub`，返回位与形参位），`jrt` 真执行 | 测试锁 | 分别锁住首轮探针 `L01`、`L02`、`L14` |

## 3. 探针结果

### 3.1 首轮留出探针复跑（26 条）

| 副本 | 符合 | 不符 |
| :--- | :--- | :--- |
| 复核对象 `bad27194` | **24** | 2（`L15` → `D265`、`X02` → `G-38`，都是首轮已登记的基线既有问题，仍开放） |
| 基线 `d762e24b` | 8 | 18 |

首轮退回的 `L01`、`L02`、`L14` 都已转为零诊断，`run` 也通过；其余 21 格结论与首轮一致。

### 3.2 本轮对抗探针（9 条，针对新的具体投影展开分支）

| 探针 | 场景 | 复核对象 | 基线 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| `R03_bind_mismatch_conc_proj_both` | 两侧都写 `-> Holder.Item`，但绑定 `str` vs `i64` | `E0114,E0345` | `E0345` | ✅ 绑定比较照常拦下，没有被展开分支掩盖 |
| `R04_same_bind_conc_proj_vs_wrong` | 同绑定 `str`，`.jni` `-> Holder.Item` vs `.jn` `-> i64` | `E0114,E0511` | `E0511` | ✅ |
| `R05_alias_host_ok` | 宿主别名 `HH.Item` vs `str` | `-`，`run` 通过 | `-` | ✅ |
| `R06_crossmod_host_ok` | `impl d.Gt for d.H`，`d.H.Item` vs `str` | `-`，`run` 通过 | `-` | ✅ |
| `R07_gen_impl_W_i64_proj` | 泛型 `impl<T>` / `impl<U>`，`Self.Item` vs `U` | `-`，`run` 通过 | `-` | ✅ |
| `R08_other_type_proj_in_impl` | 在 `impl Gt for Holder` 里写别的宿主 `Other.Item`（`i64`）vs `str` | `E0114,E0511` | `E0511` | ✅ 宿主不是 `Self` 时不借用本 `impl` 的绑定 |
| `R01_two_traits_conc_proj_in_Gn` | `Holder` 同时实现 `Gt`（`Item=str`）和 `Gn`（`Item=i64`），`Gn` 的 `impl` 里 `.jni` `-> Holder.Item` vs `.jn` `-> i64` | `-`，`run` 通过 | `-`，`run` 通过 | 观察格，见下 |
| `R01s_two_traits_single_file` | 同一写法放进单文件 | `E0345` | `E0345` | 对照：类型检查判 `Holder.Item` 有歧义 |
| `R02_two_traits_consumer_str` | 跨模块使用方把 `h.b()` 当 `str` 用 | `E0345` | `E0345` | 失败关闭，不放行错误程序 |

**关于 `R01`：** 按 next/01 §1.1，`ConcreteT.Name` 只有在 `impl` 唯一时才归一，所以 `Holder` 有两个同名 `Item` 时，`Holder.Item` 是有歧义的，单文件写法会报 `E0345`。但在配对模式下，`.jni` 签名里的这个歧义投影在声明处不报错，基线也是零诊断。返工后的配对比较在 `Gn` 的 `impl` 里把 `Holder.Item` 当成本 `impl` 的 `Self.Item`，所以比较这一步也不报。实际影响：同模块 `.jn` 按自己的签名（`i64`）检查，跨模块使用方失败关闭报 `E0345`（`R02`），不存在“`check` 通过、`run` 报 `illtyped`”的情况，因此不是健全性缺陷，也不是本单引入（基线结论相同）。已登记 **`D266`**，建议和 `D265` 一起，在具体投影统一归一时处理。

## 4. 撤回变异（`/tmp` 临时副本，测完已删除）

| 变异 | `spec_corpus --only=E0114,E0511` | 红的条目 |
| :--- | :--- | :--- |
| M5 撤掉“宿主等于 `selfType` 时走 `expandSelfAssoc`” | 61/64 | `E0114-P18`、`P19`、`P20` 多 `E0114` |
| M2b 撤掉 `Self.Name` 调 `expandSelfAssoc(1)` | 56/64 | `E0114-P11`～`P15`、`P17`、`P19`、`P20` 多 `E0114` |
| 还原 | 64/64 | — |

M5 与实施方自报 61/64 一致。实施方的 M2 报 55/64，比本轮 M2b 多红一条 `P18`，因为实施方撤的是整个展开入口，而 M2b 只撤了 `Self.Name` 那一处调用，两者口径不同，不矛盾。M1、M3、M4 首轮已复核，本轮未改相关代码，采信实施方 §8.6 的数字。

## 5. 实施方数字核对

- `patch_census`、fuzz 健全性 0/0、留出探针“符合 24 / 不符 2”与本轮实测一致。
- 实施方写 `regress --full` 41/41，主控事实写 40/40。主控分项共列 E1～E40 加 E16x，合计 41 项，两边只是计数口径不同，没有失败项。
- 台账：`D258` 状态列只在末尾追加；`D263`～`D265` 和 `G-38` 是新增行，没有改写已有内容。

## 6. 台账收尾

- `D258` 状态列末尾已追加“ → **已验收（根本，报告 2026-11-25_d258_paired_assoc_binding_acceptance_rework.md）**”。
- 新增 **`D266`**（Minor，基线既有，范围外）。
- 首轮登记的 `D265`、`G-38` 仍开放；`D263`、`D264` 仍开放。本单没有落地提案，不改提案状态。

## 需留意事项（告知）

1. 新登记 **`D266`**：配对 `.jni` 签名里有歧义的具体投影 `Holder.Item`（宿主有两个同名关联类型）在声明处不报错，使用处失败关闭报 `E0345`；属基线既有问题，建议与 `D265` 同单处理。
2. 首轮登记的 `D265`（自由函数 / 其他 `impl` 宿主的具体投影误拒）与 `G-38`（`impl` 里写 trait 未声明的关联类型，规范未定）仍开放。
3. 范围外的 `D263`（`impl` 形参约束不比较）、`D264`（`const` / `static` 不比较）以及门禁内的 `DelegateClause` 仍未比较，留后续单。

## 流程摩擦

无。
