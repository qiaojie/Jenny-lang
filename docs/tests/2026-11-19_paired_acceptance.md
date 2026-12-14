# 配对一致性单 验收报告（`T-20261119-d201-d199-paired`）

- **验收：** `claude-acceptance`，2026-11-19
- **对象：** 分支 `fix-1118`，`antigravity-noen` 提交 `642ba17f`（实现，规范与编译器同批）、`733cefb9`（日志与台账）；起点 `c5f2cc7d`。交接单写的接手方是 `claude-code`，实际由 `antigravity-noen` 实施（用户改派），记一笔。
  [交接单](../handoff/T-20261119-d201-d199-paired.md)、[任务日志](../log/tasks/T-20261119-d201-d199-paired.md)。
- **结论：通过，带一项待用户确认（U1）。**
  - 七项（`D201`、`D199`、`D194`～`D198`）全部关闭，修法性质都是根本，`patch_census` 七列不变。
  - **U1：** 实施方把 `D195` 的“`.jn` 不得新增属性”从 `@operator` 推广到了**全部属性**，规范文字也这样写了。现在 `.jni` 没写、`.jn` 写了 `@safe("…")` 也报 `E0114`。这超出了裁定原文，请用户确认，见 §4。
- **新登记：** `D210`、`D211`，都是 Minor、起点就有，不影响本单关闭，见 §3。

## 1. 复测（提交态 `git archive 733cefb9` 导出副本）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **39 / 39**；交叉校验 1703 条 × 6 遍（含逐条起进程）差异 0；总耗时 203.7 秒。E1 / E2 / E3 / E26 四项真值源全过（`diag-check` 134 码）；E16 1703 条（run 1647 / 1647）；E23、E24 健全性缺陷 0 / 0；E39 不符 0 |
| `regress --catalog` | 309 / 309 一致 |
| `impact_scan`（`c5f2cc7d` ↔ `733cefb9`，全仓） | 可比 3532；相同 3518；新增拒绝 10、其他变化 4，全部是 `docs/tests/2026-11-11_*` 探针里的 `.jn` 重述类型不一致（`D197`）和多出的 `pub` 项（`D198`）；新增接受 0；`library/`、`benchmarks/` 零变化；内容不同 2 个（`E0104-P2` 恢复方法调用，`E0109-P5` 按用户裁定把 `main` 改为私有）。与日志 §6.2 逐条相同 |
| `patch_census` | `51 / 22 / 6 / 271 / 103 / 36 / 9`，与起点逐列相同 |
| `fuzz` 新种子 | `--seed 20261195 --n 3000`：接受 405（干净 279），健全性缺陷 **0 / 0**；R5b 0 |

## 2. 读 diff 与修法性质

| 项 | 修法 | 判断 |
| :-- | :-- | :-- |
| `D201` | `gen.ts` 的 `implTypeParamsOf` 删去 P-24 之前的隐式形参回退，直接返回 `d.typeParams`；字典个数按 `tps.length` | **根本**。回退会把特化实参当成 impl 形参，并且结果依赖输入文件顺序，删掉之后与检查器同规则。留出探针 `a01`、`a03`、`a04` 在起点分别是 `illtyped` / `unrunnable`，现在都 pass；`a02`（`impl<T> G<T>`）无回归 |
| `D199` | 配对检查从 `package.ts` 挪到名字解析和 `stampPackage` 之后的 `sema/check.ts`，按 `declKey` 加跨模块别名展开比较；`.jn` 优先用本文件的导入；`corpus.ts` 里的重复调用删除 | **根本**，仍只有 `blueprint_signature.ts` 一个定义处。`b02`（限定路径对成员导入）、`b03`（跨模块别名链）在起点误报，现在接受；`b04` 仍拒 |
| `D195`、`D194` | 签名比较加上属性与可见性；`gen.ts` 发射算符时，按契约表沿用 `.jni` 的 `@operator` | **根本**。属性的口径超出裁定，见 §4 |
| `D196`、`D197` | `typeBodyDiffs` 比较 struct / enum / error 的形参、字段、变体（含顺序、字段可见性、文案）；`mergePairedAst` 改为一律以 `.jni` 为准，只取 `.jn` 的函数体和私有项 | **根本**。`f04` 证明私有辅助方法和私有类型都保留；`g01` 证明契约仍然织入 |
| `D198` | 同一入口检查 `.jn` 的 `pub` 项，新码 `E0115`（`next/08`、`surface/02` 同批登记） | **根本** |

## 3. 留出探针与新发现

目录 [`2026-11-19_paired_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/) 下有 26 个探针，每个是一个子目录，放 `case.jni` + `case.jn`，部分带 `Tapestry.toml` 做成多模块包。“起点”列是 `c5f2cc7d`，“当前”列是 `733cefb9`。

| 探针 | 起点 | 当前 | 说明 |
| :-- | :-- | :-- | :-- |
| `a01_trait_impl_spec` | 零诊断 | 零诊断 | D201：配对的 trait 特化 impl，泛型函数经约束调用；起点 `illtyped`，当前 `jrt` pass |
| `a02_generic_impl` | 零诊断 | 零诊断 | D201 回归：`impl<T> G<T>`，当前 pass |
| `a03_spec_impl_generic_method` | 零诊断 | 零诊断 | D201：特化 impl 上的泛型方法；起点 `unrunnable`，当前 pass |
| `a04_two_spec_impls` | 零诊断 | 零诊断 | D201：同一结构体两个特化 impl，`.jn` 顺序与 `.jni` 相反；起点 `illtyped`，当前 pass |
| `b01_alias_local` | 零诊断 | 零诊断 | D199：本模块别名对原类型，当前 pass |
| `b02_qualified_vs_imported` | E0114 | 零诊断 | D199：`.jni` 用成员导入，`.jn` 用限定路径 `case.a.Foo`；起点误报 |
| `b03_alias_chain_cross` | E0114 | 零诊断 | D199：跨模块别名链 `L2 = L1 = Vec<i64>`；起点误报 |
| `b04_alias_wrong_target` | E0114 | E0114 | D199 反例：别名展开后是 `Vec<i64>`，`.jn` 写的是 `Vec<u8>` |
| `b05_local_shadow_jn` | 零诊断 | 零诊断 | **新登记 `D210`**：`.jn` 导入的 `case.a.Foo` 与 `.jni` 本地声明的 `Foo` 同名，零诊断（单文件写法报 `E0317`，见 `x_single_shadow`） |
| `c01_safe_only_jn` | 零诊断 | E0114 | **待用户确认 U1**：`.jni` 没写、`.jn` 写了 `@safe(…)`，现报 `E0114` |
| `c02_op_on_jn_only_private_impl` | 零诊断 | 零诊断 | `.jn` 私有 impl 上的 `@operator`（该 impl 不在蓝图里），接受，`a + b` 能执行 |
| `d01_impl_method_vis` | 零诊断 | E0114 | D194：impl 方法 `.jni` 是 `pub`、`.jn` 是 `pkg` |
| `e01_variant_order` | 零诊断 | E0114 | D196：变体顺序不同 |
| `e02_field_vis` | 零诊断 | 零诊断 | D197：`.jn` 省略字段可见性，接受 |
| `e02b_field_vis_explicit` | 零诊断 | E0114 | D197：字段可见性 `pub` 对 `pkg` |
| `e03_tp_rename` | 零诊断 | 零诊断 | D197：类型形参改名 `S<T>` / `S<U>`，按位置归一，接受且能执行 |
| `e04_alias_restated_diff` | 零诊断 | 零诊断 | **新登记 `D211`**：`.jn` 重述 `type H = B1`，`.jni` 是 `H = A1`，零诊断，`.jn` 的写法被静默丢弃 |
| `e05_trait_restated_diff` | 零诊断 | 零诊断 | **新登记 `D211`**：`.jn` 重述 trait，方法返回类型不同，零诊断 |
| `e06_err_message` | 零诊断 | E0114 | D196：`error` 变体文案不同 |
| `e07_trait_impl_method_sig` | E0511 | E0511 | trait impl 方法模态不同，由 trait 一致性 `E0511` 拦住（起点相同） |
| `f01_pub_const` | 零诊断 | E0115 | D198：`.jn` 多出 `pub const` |
| `f02_pkg_fn_ok` | 零诊断 | 零诊断 | D198：`pkg fn` 不报 |
| `f03_pub_method_new_impl` | 零诊断 | E0115 | D198：`.jn` 新 impl 块里的 `pub` 方法 |
| `f04_private_helpers_run` | 零诊断 | 零诊断 | 合并：蓝图 impl 块里的私有辅助方法、私有结构体都保留，能执行 |
| `g01_requires_woven` | 零诊断 | 零诊断 | 合并：`.jni` 的 `requires` 仍织入 `.jn` 函数体，`f(0)` 运行时报 `CONTRACT_VIOLATION` |
| `x_single_shadow` | E0317 | E0317 | 对照：单文件里“导入同名 + 本地声明”报 `E0317` |

**新登记 `D210`（Minor，起点就有）：** `.jn` 用 `import case.a.{Foo}` 导入一个类型，名字与 `.jni` 本地声明的 `Foo` 相同。检查器零诊断，而单文件写法报 `E0317`。合并后 `f` 的形参取 `.jni` 的本地 `Foo`，`.jn` 作者以为的却是 `case.a.Foo`。函数体按合并结果定型，所以不会造成健全性问题，但这种名字冲突应当像单文件一样报 `E0317`。

**新登记 `D211`（Minor，起点就有，需要用户裁定）：** `.jn` 重述 `trait` 或类型别名时，内容与 `.jni` 不同也零诊断。合并以 `.jni` 为准，`.jn` 的写法被静默丢弃。裁定原文只覆盖 struct / enum / error。建议二选一：
- A：把 trait 和类型别名也纳入“重述须完全一致”；
- B：禁止在 `.jn` 重述它们。

我倾向 A，与 `D196` / `D197` 同口径。

## 4. 待用户确认（U1）：`.jn` 不得新增的属性范围

裁定原文（`D195`）讲的是 `@operator`：“`.jn` 可以不写，沿用 `.jni`；两侧都写须相同”。实施方把“`.jni` 未写而 `.jn` 新增也算不一致”用在了**全部属性**上，surface/02 §1 写成“属性（如 `@operator`）”。现行可写在函数上的属性除了 `@operator`，还有 `@safe`（申明 guard 逃逸安全，消 `W0201`），另有 vnext 的 `@dynamic`。

- **A：确认现行实现。** 所有属性都随声明，要写就写进 `.jni`。规则只有一条，`@safe` 的申明文字也能在蓝图里被审阅。全仓目前没有受影响的代码。
- **B：只管声明属性。** `@operator` 这类属性随声明；`@safe`、`@dynamic` 这类讲实现细节的属性，允许只写在 `.jn`。要在 next/09 给属性分类，再改编译器和语料。

**建议取 A**：规则单一，没有现存代码受影响。以后如果出现实现专用的属性，再按 B 细分。

## 5. 撤回变异（验收线另做两刀）

| 刀 | 改动 | 结果 |
| :-- | :-- | :-- |
| V1 | `stamp_package` 解析 `.jn` 时不优先用本文件导入（改为整份 `.jni` 兜底） | `E0114-N14` 红（缺 `E0114`） |
| V2 | `E0115` 不查类型、常量、静态项 | `E0115-N2` 红；留出探针 `f01`（`pub const`）也转为零诊断 |

实施方的 M1～M6 不重做。

## 6. 用户裁定（2026-11-19）

用户提出：`.jni` 里写 `@safe` 是暴露实现细节；先写蓝图时，作者也想不到要写它。验收线据此收回 §4 “取 A”的建议，改为建议 B。用户按建议裁定：

- **U1 取 B：** 属性分为声明属性与实现属性。
  - 声明属性（`@operator`、`@builtin`、`@repr`、`@non_suspendable`、`@tls`）沿用 `D195` 规则；
  - 实现属性（`@safe`）只写在 `.jn`，不参与配对比较，合并时保留；
  - `.jni` 上写实现属性报 `E0112`；
  - `@dynamic` 待定。
- **`D211` 取 A：** `.jn` 重述 trait 和类型别名，必须与 `.jni` 完全一致，否则报 `E0114`。

两项合成交接单 [`T-20261119-paired-attrs-d211`](../handoff/T-20261119-paired-attrs-d211.md)，排在 `T-20261119-d193-backend-typeset-cand` 之前。
