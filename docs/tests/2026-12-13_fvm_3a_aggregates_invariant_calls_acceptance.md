# FVM-3a 独立验收报告：聚合体 ADT、`char` 标量域、`struct invariant` 边界、模块化调用摘要、有界内联与 `--tcb-report`

- **任务 ID**：`T-20261214-fvm-3a-aggregates-invariant-calls`（批次 `B-20261214-fvm-3a`）
- **验收线**：`claude-acceptance`（2026-12-14，编排 `ACCEPTING` 阶段，首轮）
- **验收对象提交**：`4575b3ae`（merge-base `8cf01e03`，改动 21 个文件；代码只在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`）
- **交接单**：[`docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md`](../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)
- **任务日志**：[`docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md`](../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md)
- **留出探针**：[`2026-12-13_fvm_3a_aggregates_invariant_calls_probes/`](./2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)
- **结论**：**退回返工**（1 个本单引入的健全性缺陷 + 1 处漏测）

---

## 1. 结论摘要

本单的大部分交付经实测是对的：聚合体 ADT 双档编码、`char` 值域与 8 个内建、模式匹配、`x13` / `x16` 守卫、`S3` 循环写入集（含循环条件里的 `mut` 调用）、跨档 TCB 记账、SCC 互递归与内联深度上限都和 jrt 对得上，或按预期证伪 / 失败关闭。

但发现 **1 个本单引入的健全性缺陷**：外层是自动合成 `Eq` 的结构体 / 元组 / `T?` / 枚举，而某个分量类型有用户 `impl Eq` 时，fv 把 `==` 编码成 SMT 结构相等，能“证明”运行期并不成立的 `ensures`（H01 / H01b，jrt 和 C99 原生都报 ensures 违例）。另外撤回“构造点 `struct_invariant` 目标”后整套测试仍全绿，构造点检验没有专门的锁（交接单 §4 第 2 条 ④ 要求）。

按验收 SOP §5 第 4 条（本单健全性缺陷绝不放行）退回返工。根因清楚、范围在本单内，可自动返工。

---

## 2. 门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | ✅ 50/50（复用 PREFLIGHT 在 `10759973` 的实测；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`（与实施方自报一致） |
| `impact_scan` | 可比文件 9996 个；预测外变化 **0** |
| 新种子 `fuzz` | 种子 `382505000`，退出码 0；健全性缺陷 0（内存）/ 0（类型）；GC 审计 0；R5b 0 |
| `fuzz --gc-fault` | 未跑（改动未触及 GC / 故障敏感路径） |
| `formal_check`（X1–X6） | 未跑（未触及 `formal/`） |
| `E19` / `E37` / `E43` | ✅ tsc 0 错误；状态登记 9 项一致；导入方向扫描 153 文件 0 违规 |

说明：现有 `regress` / `fuzz` 都不经过 `jenny verify`（`E51`/`E52` 留待 `FVM-4`），所以上面的绿灯**不覆盖** fv 的健全性；fv 的健全性只能靠下面的双层套件、留出探针和撤回变异。

### 2.1 验收线复测（待验树，`compiler/` 下 `node tests/fv/run_tests.ts`）

| 项 | 实施方自报 | 验收实测 |
| :-- | :-- | :-- |
| Z3 版本 | `5.4.1 - 64 bit`（hashcode `145c0c51…`） | 同（`/home/ubuntu/.local/bin/z3`） |
| 纯 Node 单元套件 | 12/12 | **12/12** |
| 真实 Z3 健全性套件 | 40/40 | **40/40** |
| 非线性乘除目标 | 5 个（证毕 4、证伪 1、unknown 0） | 同（耗时 1471ms / 1472ms，两次） |
| 全套耗时 | — | 约 51.5s |

实施方自报数字与复测一致。

---

## 3. 五维留出探针

探针放在 [`2026-12-13_fvm_3a_aggregates_invariant_calls_probes/`](./2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)，全部 `jenny check` 零诊断。“对拍”指同一程序用 `jenny run --fn` 在 jrt 上实跑，看验证结论是否与运行期一致。

| 编号 | 维度 | 构造 | 实测 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| **H01** | ① 本地 | `Inner` 有用户 `impl Eq`（恒真），`Outer { i: Inner, k }` 自动合成 `Eq`；`f(a, b)` 在 `a != b` 时 `ensures result == false`，返回 `o1 == o2` | **verify：`f` 证毕（退出码 0）**；jrt `--fn probe`：`CONTRACT_VIOLATION: ensures`；C99 原生：`[jenny_rt FAULT] CONTRACT_VIOLATION`，退出码 1；**基线**：`ConstructExpr` 失败关闭 | ❌ **本单健全性缺陷** |
| **H01b** | ① 本地 | 同一 `Inner`，外层换成元组 `(Inner, i64)`、可空 `Inner?`、枚举载荷 `E.A(Inner)` | **verify：`ft` / `fo` / `fe` 全部证毕**；jrt `pt` / `po` / `pe` 全部 ensures 违例；**基线**：3 处全部失败关闭 | ❌ 同根因 |
| H02 | ① 本地 | 循环条件 `while inc(mut x)`（带契约被调方 / 内联助手两种），错误的 `ensures result == 1` | 两函数都证伪（反例 `x = 5`）；jrt 同样故障 | ✅ |
| H03 | ① 本地 | `char.from_u32` 代理项与超界、`len_utf8` 各档边界、`is_ascii*`（含 `0x0B` 不算空白）、`.as<u8/u16/i8>()` 截断、`char.MAX/MIN/REPLACEMENT_CHAR/BITS` | 8 函数全证毕；jrt `p1..p8` 全部 pass | ✅ |
| H04a | ① 本地 | `pub fn early(mut self)` 在循环中写坏不变式后早退 `return` | 早退点与正常出口都证伪 `struct_invariant` | ✅ |
| H04b | ① 本地 | 外层 `S` 的 `pub` 方法写坏嵌套字段 `self.t.x`（`T` 的不变式） | 出口按递归不变式证伪（`T invariant #2`）；只读方法 `good` 借入口假设证毕 | ✅ |
| H04c | ① 本地 | 未标 `@verify`、带 `invariant` 且含 `pub` 字段的结构体作 `@verify` 函数形参 | `FV_UNSUPPORTED_CONSTRUCT`（x16） | ✅ |
| H04d | ① 本地 | `pub fn` 返回 `W.One(R)` / `(R, i64)?` 时写坏 `R` 不变式 | 两处出口都证伪 | ✅ |
| H05 | ②③ 成员导入 / 模块限定 / 别名 | `a.inc(x)`、成员导入 `inc(x)`、别名 `AR = a.R` 的方法调用 | 一律 `FV_UNSUPPORTED_CONSTRUCT`（找不到被调函数索引），不会静默证毕 | ✅（保守，见 §7） |
| H05b | ②③ | 模块限定 `b.Q`（带 invariant + `pub` 字段）作参数 | x16 失败关闭；成员导入的 `R` 作参数可证 | ✅ |
| H06 | ④ 同名异源 | 调用方局部名与被调方形参名交叉互换（契约摘要、内联、结构体 `mut` 实参） | 3 函数证毕；jrt 全 pass | ✅ |
| H07 | ① 本地 | 守卫穿透、记录变体、`char` 字面量模式、嵌套元组 / 可空模式、`is` + `&&` 绑定、`guard is`、`??` 右侧惰性求值（`co(7, 0)` 不得除零） | 5 函数证毕；jrt 全 pass | ✅ |
| H08 | ① 本地 | BitVec 档结构体 `u64` / `i8` / `char` 字段、`T?`、元组 | `u64 < 2^63` 正确证伪（无符号比较未退化）；`i8` 值域、`char` 代理项排除证毕；`u64` 加法溢出证伪 | ✅ |
| H09 | ⑤ `.jni`/`.jn` 配对 | 可见性只写在 `.jni`；`pub fn shift(mut self)` 写坏不变式后调用带契约的私有方法 `peek` | `peek` 记 `unverified_ensures` TCB；`--all` 时 `peek` 因入口不假设不变式而证伪 | ✅（x13 封堵） |

### 3.1 H01 缺陷说明

- **规范依据**：[`R03 §1.2`](../design/specs/reference/03_traits_and_generics.md) 第 2 条（`Eq` / `Ord` / `Hash` 各类型类别满足与自动合成规则）：元组“按分量归纳满足 `Eq`”；`T?` “两边都非空时按 `T` 的 `Eq` 比较内层”；用户名义 `struct` / `enum` “条件自动合成 `Eq`”，合成结果递归使用字段 / 载荷类型的 `Eq`。所以分量类型的用户 `impl Eq`（或 `@operator("==")`）会决定外层 `==` 的结果。jrt 与 C99 都按这个语义执行。
- **实现现状**：`compiler/src/fv/vir_lower.ts` 的 `BinaryExpr` 分支只检查**这一个表达式节点**上的 `inst.opCall` / `inst.callee`（设计卡 `FC-4`）。外层自动合成时，节点上没有用户 `callee`，于是整体降成 SMT 的 `=`（ADT 结构相等），分量的用户 `Eq` 被跳过。
- **影响**：任何“外层聚合体相等、分量有自定义 `Eq`”的 `==` / `!=` 都可能证出假结论。基线 `8cf01e03` 对同样程序一律失败关闭，所以是本单引入。
- **修法方向（供返工参考，不限定实现）**：对聚合体 `==` / `!=`，按操作数的 VIR / Core 类型递归检查全部分量（结构体字段、枚举载荷、元组分量、`T?` 内层，含泛型实例化后的实参），只要有一个分量类型有用户 `Eq` 实现（显式 `impl Eq` 或 `@operator("==")`）就报 `FV_UNSUPPORTED_CONSTRUCT`。判定“有没有用户 `Eq`”应复用 sema 现有的 trait 实现索引，不要另建按类型名查的表。

---

## 4. 撤回变异（`/tmp` 副本，每刀只改一处，跑 `node tests/fv/run_tests.ts`）

实施方已做过 M1～M5（x13、x16、S3、SCC、模块内 `pub` 调用点）。验收线另挑 6 刀没被覆盖的分支：

| 刀 | 撤回内容 | 结果 | 被哪条用例击杀 |
| :-- | :-- | :-- | :-- |
| V1 | 补充 3：`panicFreeUncheckedEntryInv` 恒为 `false`（`panic_free` 调用方不再给同模块 `pub` 被调方记 TCB） | ✅ 击杀（Z3 39/40） | `负例锁 S6 + 补充 1 + 补充 3 …`：“panic_free 调用方未检调用点 struct_invariant … 必须记 unverified_ensures” |
| V2 | 确认项 1：x16 只拦 `pub`、放过 `pkg` 字段 | ✅ 击杀（单元 11/12） | `FC-1/FC-2/…` 失败关闭矩阵 |
| V3 | 内联深度上限 `depth > MAX_INLINE_DEPTH` 放宽一层 | ✅ 击杀（单元 11/12，Z3 39/40） | `call_graph` 深度 5 失败关闭；Z3 超深内联锁 |
| **V4** | **构造点 `struct_invariant` 目标整段不发**（把条件改成 `invariants.length > 99`） | ❌ **存活（单元 12/12，Z3 40/40）** | 无 |
| V5 | 跨档判据：被调方只要 `verified` 就免记 TCB（不看是否 ≥ `contracts`） | ✅ 击杀（Z3 39/40） | 跨档 TCB 锁 |
| V6 | `full` 档只对 `@trusted` 被调方记 `assumes_termination` | ✅ 击杀（Z3 39/40） | 跨档 TCB 锁 |

**V4 存活的原因**：现有“构造点”负例（`s8_ret_wrap`、`s8_unannotated_ctor` 等）构造出的坏值都会再从 `pub fn` 出口返回，被**出口**检验抓住；没有一条用例让坏构造只在构造点暴露。交接单 §2.2 第 3 条要求“每个 `S { ... }` 构造位点发射 `Goal(kind: "struct_invariant")`”，§4 第 2 条 ④ 要求构造位点破坏不变式必出反例，这条锁缺失，按 SOP §4 第 3 条判漏测。

---

## 5. 修法性质独立判定

| 项 | 实施方自报 | 验收判定 | 依据 |
| :-- | :-- | :-- | :-- |
| 1 聚合体 ADT 双档编码 | 根本 | **根本** | `adt.ts` 单一类型实例化与拓扑排序，`smt_emit.ts` 按函数档位统一取 Sort；H08 实测双档无混用 |
| 2 `char` 值域与 S6 重注入 | 根本 | **根本** | `emitTypeRangeConstraint` 对所有 `enforceRange` 变量递归注入；H03 / H08 对拍一致 |
| 3 模式匹配与 `??` | 根本 | **根本** | `vir_pat.ts` 统一分解；H07 对拍一致 |
| 4 `struct invariant` 四边界与 x13 / x16 | 根本 | **根本（构造点缺锁）** | 判据集中在 `call_graph.ts`（`isPubInvariantBoundary`）与 `adt.ts`（`findNonPrivateStructField`），复用 `isDropHook`；H04a–d、H09 正确。构造点目标实现在，但无锁（V4） |
| 5 调用摘要、跨档重译、S3、SCC | 根本 | **根本** | 复用 `resolveEffectiveFnContracts` / `lookupFnBlueprintDecl`，无平行配对表；H02、H06 正确 |
| 6 有界内联 | 根本 | **根本** | V3 被击杀 |
| 7 跨档 TCB 与 `--tcb-report` | 根本 | **根本** | V1 / V5 / V6 被击杀 |
| 8 反例解码 | 根本 | **根本** | 探针反例渲染正常 |
| — 聚合体 `==` / `!=` 的用户 `Eq` 拦截（`FC-4`） | 根本 | **不健全（只看表达式节点，未按类型递归）** | H01 / H01b |

没有发现 `// TEMP` 临时措施或按语法形状的平行表。

---

## 6. 实测核对、台账与提案

- **实施方数字**：单元 12/12、Z3 40/40、非线性 5 目标（4/1/0）、Z3 版本均已复测一致；`patch_census`、`impact_scan`、`regress` 50/50 与主控事实块一致。M1～M5 变异的耗时与击杀用例未逐一重跑（验收线另做了 V1～V6）。
- **文件边界**：`git diff --stat 8cf01e03..4575b3ae` 显示代码只改了 `compiler/src/fv/**` 与 `compiler/tests/fv/**`，`syntax` / `verify` / `sema` / `backend` / `jenny_cli.ts` / `regress.ts` / 规范 / `library` / `runtime` / `formal` 都没动。
- **`D474` 防线**：保留（`FVM-2` 的缺陷 A 锁仍在套件里通过）。
- **台账**：交接单没有点名本单关闭的台账条目；结论为退回返工，不追加任何状态轨迹。
- **提案**：结论为退回返工，`P-41` 状态行不动。

---

## 7. 返工清单

1. **【健全性，必改】聚合体相等不得绕过分量的用户 `Eq`。** 对 `==` / `!=`，当操作数是结构体 / 枚举 / 元组 / `T?` 时，递归检查全部分量类型（含泛型实例化后的字段类型、`T?` 内层、枚举各变体载荷）；任一分量类型有用户 `Eq`（显式 `impl Eq` 或 `@operator("==")`）就报 `FV_UNSUPPORTED_CONSTRUCT`。“有没有用户 `Eq`”复用 sema 已有的 trait 实现索引，不另建按类型名查的表。补 Z3 锁：把 H01 / H01b 四种外层形态（结构体、元组、`T?`、枚举载荷）都写成用例，断言失败关闭（退出码 1，不得是 `verified`）；同时保留一个所有分量都是自动合成 `Eq` 的正例仍能证毕。
2. **【漏测，必补】构造点 `struct_invariant` 专门锁。** 补一个只有构造点能抓住的负例，例如：`@verify("contracts")` 的**私有**函数里构造 `S { lo: 10, hi: 0 }` 后只读其字段、不从 `pub` 出口返回，也不传给 `pub fn`；断言报告里有 `kind = "struct_invariant"` 的证伪目标，且位置在构造表达式。补好后在日志里写明对 V4（撤回构造点目标）的击杀实测。
3. **【文档】** 在任务日志追加返工记录（每项标根本 / 临时）；交接单末尾追加 `## 完成情况汇总（返工）`。

---

## 需留意事项（告知）

- **跨模块调用一律失败关闭**：H05 实测，`a.inc(x)`、成员导入 `inc(x)`、别名类型上的方法调用都报 `FV_UNSUPPORTED_CONSTRUCT`（“找不到被调函数的模块索引记录”）。这是保守做法，不影响健全性，也符合交接单“同模块内调用”的范围；但设计卡 §3.3 第 3 条写了“已装载外部模块函数”走模块化摘要，实际没有做到。跨模块摘要建议在 `FVM-3b` / `FVM-4` 排期时明确。
- **`regress` 不覆盖 fv 健全性**：`E51` / `E52` 留到 `FVM-4`，在那之前 fv 的回归只靠 `compiler/tests/fv/run_tests.ts` 手动跑（需要 Z3）。本单 50/50 绿灯不说明 fv 健全。
- **规范灰区仍未入台账**：第 0 步确认项 4 要求登记“trait 实现方法和 `pkg` 函数不算 `struct invariant` 边界”这一灰区，实施方只写在日志 §10，建议由项目负责人决定是否登记台账（本轮结论为退回，验收线不代为登记）。
- **导入的带 invariant 结构体作 `pub fn` 形参会被自动假设不变式**（H05b 的 `g1`），而该结构体所在模块本次并未验证，也没记 TCB。由于跨模块调用全部失败关闭、外部模块的私有字段也读不到，这个假设目前观察不到效果；等跨模块摘要落地时需要一并考虑是否记 TCB。

## 流程摩擦

- 无。
