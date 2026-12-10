# P-38：显式只读切片 `[]T` 与独占可变切片 `mut []T` 提案

- **编号：** `P-38`
> **状态（2026-12-04 实施完成）**：第 2 步收官（`P38-2`：`jrt` 独占标签栈与 `EXCLUSIVE_VIOLATION` 预言机、四微矩阵双轨语料、Lean 16 槽与 `E42` 同步关闭 `FM2`、`Phase 1.1-G4a` 知识包刷新）实施单 `T-20261204-p38-2-jrt-oracle-and-formal` 自检通过，待独立验收（全案第 1 步 `P38-1` 已验收，第 2 步待独立验收收口）。 → **已验收（报告 2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md）**
> **状态（2026-12-04 实施完成）**：第 1 步（`P38-1`：显式 `[]T` / `mut []T`、双轨 `Origin`+`Loan`、同批修 `mut dyn`、`arena active_slice_muts` 与全仓迁移）实施单 `T-20261204-p38-1-mut-slice-core` 自检通过，待独立验收（第 2 步 `P38-2` `jrt` 独占标签栈、`formal/` 同步及 Skill/语法卡另单承接）。 → **已验收（报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**

- **状态：** **`v2.2` 已整案拍板（2026-12-04，用户按推荐选项 `A` 拍板全部 `P38-Q1`～`Q16`，见[附录 F](#附录-fv22-e-m1-修补对账与用户拍板结论2026-12-04)）；已闭环 `E-M1`，待 1 项快速确认（`T-20261204-p38-v2-2-confirm`）后即开工 `P38-1`**
- **级别：** **A 级语言变更**（新增独占可变切片视图类型构造器 `mut []T`；收紧 `[]T` 为恒只读共享切片；确立存储 `Origin` + 借链令牌 `loan:x@seq` 双轨独占视图模型并同批修补 `mut dyn` 基线漏洞；废止 `[]T` 隐式权限跟随、`!ro` 只读传染与跨切片 `elemFrozen` 隐式追踪）
- **来源：** 2026-12-03 台账 [`D367`](../../../ledger/compiler.md#d367)（同源双切片 `g(r, mut s)` 触发 `[STALE_REF]`）根因复盘与“消除隐式暗箱、显式优先”原则复审（同步回应观察项 [`AF1`](../../../ledger/ai_friction.md#af1) 与 `D233`/`D335`/`D337`/`D367` 连环复发，以及 `v1` 红队评审实测检出的基线既有 `mut dyn` 漏洞 [`D369`](../../../ledger/compiler.md#d369)、[`D370`](../../../ledger/compiler.md#d370)，符合 AGENTS.md 铁律 5 结构方案要求）
- **协同与承接关系：**
  - 统一全语言全部 5 类视图/引用窗口的显式读写分离范式：`str`（恒只读）、`[]T` / **`mut []T`**、`dyn Trait` / **`mut dyn Trait`**（[core/03 §3.1](../../specs/reference/09_views_and_origin.md) 同批由“按值转发”升格为借链令牌独占重借）、`borrow T` / **`borrow(mut) T`**（[next/05](../../specs/reference/12_handle_and_runtime_borrow.md)）、`arena []T` / **`arena(mut) []T`**（[next/04 §6.6](../../specs/reference/11_arena_domain.md)）；
  - 承接并大幅简化 [`P-37`](../v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `BG1` / `D335` / `D337` / `AF1` 与 `D233` 的隐式追踪机制，在 **`S2.8-Z` 同步卷升格、`v0.2` 净版规范 `Spec-Clean`、`library/std` Wave 1A（25 单元）与 C99 后端开工前的最后低成本窗口**收口切片与独占视图语义；
  - **拍板前纪律**：不修改任何现行规范卷（`core/`、`surface/`、`next/`）、`library/builtin/*.jni` 真值源、生成物、编译器源码或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 根本问题：单一 `[]T` 揉合正交维度 + `mut dyn` 基线独占锁缺少借链承载者

早期设计以“废除 `&T` / `&mut T` / `<'a>`、只用绑定（`val`/`var`）与参数三态（默认/`mut`/`own`）表达借用意图”为原则，将切片 `[]T` 类比于拥有型容器 `Vec<T>`，未拆分只读切片与可变切片类型。

经过 Stage 2 实测复盘，该原则应明确拆为三个独立命题：
1. **普通拥有值的参数三态（默认 / `mut` / `own`）**：经得起检验（与 Swift / Mojo / Hylo 趋同），应保留；
2. **废除显式生命周期 `<'a>`（改用 `Origin` + `FlowImpl`/`FlowContract`）**：85%～90% 场景显著降噪，边界可控，应保留；
3. **一等借用视图 `[]T` 不区分只读与可变**：**存在结构性裂痕**。`val`/`var` 控制的是**绑定槽自身能否重绑**；而视图是指向外部存储的窗口，**“窗口本身可重绑（游标移动）”与“透过窗口可修改外部元素”是两个正交维度**。

将二者强行合并，导致检查器在“表面单一 `[]T`”之下长出了多层用户与 AI 不可见的隐式机制，连续引发 4 轮缺陷与摩擦；同时，2026-12-03 红队评审实测（[附录 A §A.3](#a3-blocker)）又揭示了一个更深层的基线事实——现行 `mut dyn Trait` 虽然在语法上拆分了只读/可变，但其检查器实现**只锁宿主、不锁独占视图绑定自身**，且允许独占视图代入泛型实参，导致 6 个基线探针 `check` 零诊断、`jrt` 报 `[STALE_REF]`（已登记基线既有 🔴 Major [`D369`](../../../ledger/compiler.md#d369)、[`D370`](../../../ledger/compiler.md#d370)）：

| 轮次 | 台账 | 现象与根因 |
| :-: | :--- | :--- |
| 1 | `D233`（🔴） | 只读形参 `xs: []T` 经 `var l = xs` 洗白成可写 → 被迫引入**隐藏标志 `!ro`**、跨函数传播 `FlowImpl.retRo`/`destsRo`，以及“结构体/元组内 `[]T` 字段强制只读（S4a）”隐式特判 |
| 2 | `D335` / `D337`（🔴×2） | `[]T` 创建时不独占宿主，同源 `val r` 与 `var s` 共存，`r[0].as_slice()` 存活期经 `s[0] = own e` 销毁元素触发 `[STALE_REF]` → 被迫引入**第二层隐藏标志 `!ef`（`elemFrozen`）** 与跨函数传播 `FlowImpl.retEf`/`destsEf` |
| 3 | `D367`（🔴） | 同源 `val r = outer.as_slice(); var s = outer.as_slice(); g(r, mut s)` 跨函数进入两个独立形参根，绕过过程内 `!ef` 触发 `[STALE_REF]` |
| 4 | `AF1`（🟡） | `P-37` 为解决内联传参新增 `as_mut_slice()`，但保留 `as_slice()` 跟随宿主可变权限，导致 `mut v.as_slice()` 报错而 `var s = v.as_slice(); f(mut s)` 放行的认知割裂 |
| 5 | `D369` / `D370`（🔴×2，基线既有） | 现行 `mut dyn` 仅锁宿主（`ownership_checker.ts:2670` 拍平 `Origin` + `core/03 §3.1` L123 按值转发）且允许作为泛型实参 → 经 `mut dyn` 派生只读视图再写（`Q01c`）、复制（`Q01`/`Q01d`）、返回（`Q04`）、闭包捕获（`Q05`）、泛型复制（`Q02`/`Q11`）均零诊断过检触发 `[STALE_REF]` |

因此，`P-38` `v2` **绝不照搬现行有漏洞的 `mut dyn` 拍平实现**，而是建立**存储 `Origin` + 借链令牌 `loan:x@seq` 的统一双轨独占视图模型**与**泛型实参 `¬IsExclusiveView` 隐式约束**，一次性让 `mut []T` 与 `mut dyn Trait` 建立在真正健全的同一地基上，并同批关闭 `D367`、`D369`、`D370` 与 `AF1`。

### 1.2 现状实测（2026-12-03 `develop` @ `fa3e54b7` / `62df1396`）

以下为当前 `develop` 基线真实 CLI 实测（含 16 个红队探针 [`docs/tests/2026-12-03_p38_review_probes/`](../../../tests/2026-12-03_p38_review_probes)，复跑命令 `bash docs/tests/2026-12-03_p38_review_probes/run_probes.sh .` 全量退出码 `0`）：
1. **`D367` 悬垂复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn` → **零诊断通过**；`jenny run --fn bad` → **`violation [STALE_REF]`**（`d367_param_slices_alias.jn:8:10`）。
2. **`D369`/`D370` 基线 `mut dyn` 6 处漏洞复现**：探针 `Q01`、`Q01c`、`Q02`、`Q04`、`Q05`、`Q11` 全部 `check` **零诊断通过**、`jrt` 报 **`[STALE_REF]`**；`Q01d`（双独占写无释放）`check` 与 `jrt` 均静默通过；`Q03` 实测现行 `mut dyn` 形参调用点必须写 `mut`（`paramEffMode` 折算）；`Q08` 实测 `id<mut dyn Tm>(d)` 可解析并实例化。
3. **认知分裂实测（`AF1`）**：
   - `E0106-N86.jn`（`bump0(mut v.as_slice())`）→ `E0106`，修复建议同时给出 `.as_mut_slice()` 与 `var s = x.as_slice()` 两条冲突路径；
   - `E0106-P26.jn`（`var s: []i64 = v.as_mut_slice(); s[0] = 9; val n = v.len()`）→ 零诊断通过（可写切片与原宿主并发共存）。
4. **词法独占锁实测**：`E0106-N4.jn`（`val d: mut dyn Tm = s; d.shrink(); return s.len()`）→ 精准报 `E0106`“位置 `s` 被 `d` 独占借用（`mut dyn`），借用期禁只读访问”，同时证实锁作用域为**词法块级**（`d.shrink()` 虽已是末次使用，块内后续读 `s` 仍被拒，符合 `core/02` 附录 A）。
5. **全仓影响面实测**：
   - `compiler/tests/spec_corpus/`：`mut <id>: []...` 共 **42 处 / 34 个文件**，`new stack ` 共 **43 处**，`arena(mut) []` 共 **45 处**，涉及 `as_slice()`/`as_mut_slice()` 共 **106 个文件**，**15 处 `impl ... for []T`**（其中 `mut self` 分为重绑头如 `E0106-N4` 与写元素如 `Slice.swap` 两类）；
   - `spec_corpus/` 之外：`library/`、`compiler/tests/runtime/`、`benchmarks/`（16 个代码/测试/基准文件）与规范卷（`core/`/`next/`/`surface/`）另计 **89 处** `mut <id>: []...`；
   - 现存全仓语料与库中 `fn(mut []` 函数类型写法为 **0 处**（故 `FnTypeParam` 中 `mut []T` 归属类型零存量静默变义风险）；
   - [`std` 模块接口清单 `v2`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) 中 **18 个签名** + `scalars.jni` 中 `char.encode_utf8` 需同步切换至 `mut []T`（详见 §7.1）。

---

## 2. A / B / C 三角取舍

| 维度 | 取舍与效果 |
| :--- | :--- |
| **A（低心智负担与消除 AI 幻觉）** | **显著提升，且如实量化代价**：遵循“显式声明优于隐式暗箱”。看到 `[]T` 100% 确定只读共享，看到 `mut []T` 100% 确定可变独占；彻底消除 `mut s: []T` 的语义二义性（区分“移动只读游标 `mut cur: []u8`”与“原地修改元素 `s: mut []i64`”）；全语言 5 类视图窗口统一为同一套显式模型。**明确代价（不回避）**：① 部分 API 成对出现（`as_slice`/`as_mut_slice`、`slice`/`slice_mut`、`split_at`/`split_at_mut`）；② 因维持词法块级锁且视图无 `drop`（`core/02` 附录 A），`val m = v.as_mut_slice(); sort(m); v.push(1)` 须套内层块 `{ val m = v.as_mut_slice(); sort(m) }; v.push(1)` 或直接内联 `sort(v.as_mut_slice())`（`Q14` 要求 `P38-1` 实测并记录语料迁移中被迫加内层块的精确处数，作为后续是否追认末次使用放宽的实证依据） |
| **B（L0 内存安全与形式化简洁性）** | **质的飞跃**：以统一的**存储 `Origin` + 借链令牌 `loan:x@seq`** 双轨模型 + **`I-Disjoint` 不变式** + **泛型实参 `¬IsExclusiveView`** 从根源消灭整类切片与 `mut dyn` 独占别名悬垂（一次性根治 `D233`/`D335`/`D337`/`D367`/`D369`/`D370`）；彻底删除面向切片的 `!ro`、`!ef` 隐藏标志及其 `FlowImpl` 附加传播边；配套 `jrt` 独占借用标签栈与 `EXCLUSIVE_VIOLATION` 故障码（`Q16`），使运行期预言机与 fuzz 能够独立检出无释放时的并发独占写违例（堵住 `Q01d` 盲区） |
| **C（零成本与原生优化潜力）** | **零运行期开销 + 正收益**：`mut []T` 与 `[]T` 物理布局完全同构（$2P$ 字节 `{ ptr, len }`，64 位 16B / 32 位 8B，零 tag、零额外运行期检查）；单向降级 `mut []T → []T` 为零指令；`jrt` 独占标签栈仅存在于参考解释器预言机中，原生 C99 后端零开销，且 C99 后端可凭借严格验证过的无别名前提对 `mut []T` 形参安全启用 `restrict` 自动向量化与冗余加载消除（目标值，待阶段 4 实测） |

---

## 3. 完整语言与类型系统设计

### 3.1 语法、EBNF 与解析器细节（`next/00` 附录 A）

完全复用 `[ "mut" ] , "dyn" , TypePath` 的前缀对称写法（记号候选见 §8 `Q1`）：

```ebnf
BaseType        = ScalarType
                | RefCtor , [ "?" ] , TypeExpr
                | "[" , Expr , "]" , [ "?" ] , TypeExpr
                | [ "mut" ] , "[" , "]" , [ "?" ] , TypeExpr   (* []T 只读切片 / mut []T 独占可变切片；[]? T ≡ ([]T)?，mut []? T ≡ (mut []T)?；[]T? 与 mut []T? 报 W0304 *)
                | [ "mut" ] , "dyn" , TypePath
                | ...
```

**无歧义解析与键位规则（LL(3)）**：
1. **`BaseType` 前缀**：`"mut"` 后跟 `"["` + `"]"` 解析为 `TypeSlice { mutable: true, elem }`，后跟 `"dyn"` 解析为 `TypeDyn { mode: "mut" }`；
2. **可空前缀（对齐 `P-27`）**：`mut []? T` ≡ `(mut []T)?`，打印器规范显示 `mut []? T`；裸写 `mut []T?` 在元素由后缀 `?` 产出时与 `[]T?` 同报 `W0304_AMBIGUOUS_NULLABLE_ELEMENT`（提示写 `mut [](T?)` 或 `mut []? T`）；
3. **`FnTypeParam` 的 LL(3) 前瞻（`rd_parser.ts:877`）**：`FnTypeParam = [ ParamMode ] , TypeExpr` 中，`isMode` 必须使用 **LL(3)** 精确区分三种以 `mut` 开头的形式：
   - `mut` + `[` + `]` → **非 `ParamMode`**，归属类型 `mut []T`（如 `fn(mut []T)`，现存全仓 0 处写法，无存量变义风险）；
   - `mut` + `[` + `<Expr>`（下一 token 不是 `]`）→ **`ParamMode mut`** + 定长数组 `[N]T`（如 `fn(mut [4]i64)`）；
   - `mut` + `dyn` → **非 `ParamMode`**，归属类型 `mut dyn Tr`（现行行为）。
   - 确需在函数类型中表达“可重绑只读切片”时写 `fn(mut ([]T))`，表达“可重绑可变切片”时写 `fn(mut mut []T)`（探针 `Q07` 已实测括号与双 `mut` 现行均可无歧义解析）；
4. **禁止 `new` 分配头写 `mut []T`**：`new mut []T ...`、`new stack mut []T ...` 一律在解析/定型期报 `E0105`（附提示：`new stack [n]T { fill: v }` 本身即返回 `mut []T`，无需在 `new` 后加 `mut`）；
5. **类型键必须携带 `mutable` 位**：`sema/types.ts` 中 `showType`、`typeKey`、`implEntityKey` 与 `layoutInstKey` 必须为 `TypeSlice` 区分 `mutable: true/false`（例如 `mut[]<T>` vs `[]<T>`），保证 `impl Ext for mut []T` 与 `impl Ext for []T` 绝不撞键；
6. **形参声明四象限（冒号明确分隔参数模态与类型，零歧义）**：
   - `fn sum(s: []i64)`：只读切片，不可重绑 `s`，不可写元素；
   - `fn parse(mut cur: []u8)`：只读切片，**可重绑游标** `cur = cur[1..cur.len()]`（或 `cur = cur.slice(1, cur.len() - 1)`），不可写元素；
   - `fn sort(s: mut []i64)`：独占可变切片，不可重绑 `s`，**可写元素** `s[i] = v` / `s.swap(i, j)`；
   - `fn drain_prefix(mut s: mut []i64)`：独占可变切片，**既可重绑游标 `s = s.slice_mut(1, s.len() - 1)`，又可写元素**。

### 3.2 类型特征谓词、`IsExclusiveView` 传染、兼容性与泛型禁令（`core/01`、`core/03`、`next/01`）

1. **特征谓词与结构传染（`next/01 §4.3` 封闭表新增 `mut []T` 行）**：
   - `IsView(mut []T) = true`（`IsView` 按既有规则传染至复合类型）；
   - **`IsExclusiveView` 封闭定义与结构传染**：
     - 基础独占视图：`IsExclusiveView(mut []T) = true`、`IsExclusiveView(mut dyn Trait) = true`；其余视图（`[]T`、`str`、`dyn Trait`、`fn(...)`）均为 `false`；
     - **结构传染**：`IsExclusiveView((T0, ..., Tk)) ⇔ ∃i, IsExclusiveView(Ti)`；`IsExclusiveView(T?) ⇔ IsExclusiveView(T)`；`IsExclusiveView(T ! E) ⇔ IsExclusiveView(T)`（错误载荷 `E` 本身已禁含视图 `E0217`）；
     - **复合值复制即独占重借**：凡 `IsExclusiveView(τ) = true` 的复合值（如 `t: (mut []T, i64)`、`opt: mut []? T`），任何绑定/传参/转发（如 `val t2 = t`）均按 §3.3 规则 3 视作**独占重借**，而非自由位复制；
   - `NonView = false`、`Boxable = false`、`ArenaStorable = false`、`TreeOnly = false`、`Send = false`、`Sync = false`、`DomainBound = false`、`NeedsDrop = false`、`TrivialCopy = false`、`UniqueMove = false`、`SharedValue = false`（`fn[copy m]` 报 `E0225`）；
   - 组合矩阵（`next/00 §1.7.1`）：`heap mut []T`、`gc mut []T`、`handle mut []T`、`borrow mut []T`、`arena mut []T`、`Vec<mut []T>`、`SlotBuf<mut []T>` 全部因 `IsView` 静态拒绝（具体位置 `E0203`，泛型实例化 `E0305` / `E0515`；`arena(mut) []T` 是 `RefCtor` 自身语法，不经 `mut []T`）。
2. **禁止 `IsExclusiveView` 作为泛型类型实参（堵死 B2 / `D370`，见 `Q10`）**：
   - **规则**：全语言所有泛型类型参数 `U`（函数泛型 `fn f<U>`、类型泛型 `struct S<U>`、`enum E<U>`、Trait 泛型 `trait Tr<U>`、`impl<U>`；不含函数类型形参 `fn(mut []T)`）默认携带隐式约束 **`¬IsExclusiveView`**；
   - 无论显式尖括号 `id<mut []T>(m)` / `id<mut dyn Tm>(d)`，还是隐式推断 `twice(both, m)` / `twice(both, d)`，只要任一泛型实参满足 `IsExclusiveView(argTy) = true`（含 `(mut []T, i64)`、`mut []? T`），一律在调用点/实例化点报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（附提示：独占视图 `mut []T` / `mut dyn` 携带类型内写权，不可代入把只读形参视作可自由共享的泛型参数 `U`；请改用具体签名或函数类型 `fn(mut []T)`）；
   - **`mut dyn` 同批适用**（关闭基线漏洞 `D370`，探针 `Q02`/`Q08`/`Q11` 全部报 `E0515`）；
   - **对 `Eq`/`Ord`/`Hash` 的连带收口**：与 `next/01` L99 禁止给 `mut dyn` 自动合成 `Eq`/`Hash` 一致，且 `<T: Eq>` 已无法以 `mut []T` 实例化，故 `mut []T` **不声明**满足泛型 `Eq`/`Ord`/`Hash` Trait；直接对两个 `mut []T` 做 `m1 == m2` / `m1 != m2` 时，经单向只读降级 `mut []T ⪯ []T` 调用 `[]T` 的只读比较（或显式写 `m1.as_slice() == m2.as_slice()`），零表达力损失且避免泛型边界矛盾。
3. **结构体 / 枚举 / 定长数组字段与 `[]T` 的不对称理由（见 `Q4`）**：
   - 探针 `Q09` 证实，现行语言允许 `struct Wrap { s: []i64 }` 持有只读切片字段（因 `[]T` 恒只读共享、可自由复制，不产生写别名危险，结构体仅传染 `IsView` 与逃逸检查）；
   - 相反，首版（`Q4=A`）**禁止 `IsExclusiveView`（`mut []T` 及含其的复合类型）作为 `struct` / `enum` / `[N]T` 字段**（报 `E0203`），**仅允许元组 `(mut []T, ...)`** 以支撑 `split_at_mut` 与包装函数返回。理由：将独占视图字段放进用户结构体与枚举会导致“部分字段投影重借、方法 `self` 隐式重借、多字段拆借”等整套 Rust 级字段借用拆分复杂度；首版将复合独占视图收敛在极简元组上，既满足全部切片拆分需求，又把复杂度锁死在可控区间。
4. **单向只读降级（`core/01 §1.4`）**：
   - **`mut []T ⪯ []T`**（与 `mut dyn Trait ⪯ dyn Trait` 同构）：允许在期望 `[]T` 的位置（只读实参、`val r: []T = m`、`return`、只读方法接收者 `self: []T`）直接使用 `mut []T`；
   - 反向 `[]T → mut []T` 严禁（报 `E0345_TYPE_MISMATCH`，提示改从可变宿主调 `.as_mut_slice()`）；
   - 可空提升与降级：`mut []T ⪯ mut []? T`、`null ⪯ mut []? T`、`mut []? T ⪯ []? T`（见 `Q7`）；
   - 类型别名透明展开：`type MutBytes = mut []u8` 展开后与直写完全等价（含 `IsExclusiveView` 检查）。
5. **`sizeof` / `alignof` / `typeid`**：
   - `sizeof<mut []T>() == 2P`、`alignof<mut []T>() == P`；`typeid<mut []T>()` 因 `IsView` 报 `E0340`。

### 3.3 L0 所有权与借用公理（双轨令牌模型 + 完整流向表，零隐式状态）

#### 规则 0：双轨令牌模型 —— 存储 `Origin` 与借链令牌 `Loan` 分离（核心地基，闭环 B1 / M1 / `D369`）

> **设计要旨**：现行检查器把“内存块活多久（存储寿命）”与“谁此刻正借着这个独占视图绑定（借用链排他）”混成单个 `Origin` 集合，造成两个方向的失败：不把视图绑定放进去就漏锁（B1 / `D369`），放进同一个 `Origin` 里又会误触发逃逸 `E0207` 与寿命先后 `E0203`（M1）。`v2` 将二者彻底拆为正交两轨：

1. **双轨数据结构**：每个存活绑定/表达式值 `v` 携带两个独立的集合：
   - **存储令牌集 `Origin(v)`**：只含底层存储宿主根（局部拥有容器 `v`、形参存储根 `in:p`、`LocalFrame`、`Static`，以及独立的 arena 局部借用根令牌 **`arena_local:m@seq`**）。
     - **唯一职责**：逃逸判定（`E0207`：`Origin(v) ∩ Locals(B) ≠ ∅`；`E0328`：含 `arena_local:*` 令牌逃出函数）、跨赋值寿命先后判定（`E0203`）、以及对底层拥有宿主的 `FrozenByView` / `MutBorrowed` 锁定。
     - **arena 局部根隔离（闭环 C-m3 / E-M1）**：`arena(mut) []T.get_mut()?`（与 `arena []T.get()?`）产出的绑定 `m` 使用专用存储令牌 `arena_local:m@seq` 而非绑定名 `m` 本身——该令牌**不参与对绑定 `m` 的锁判定**（`target ∈ Origin(y)` 排除 `arena_local:*`，对 `m` 的借链锁定仍由 `Loan` 轨的 `loan:m@seq` 承担），但**照常作为 `m` 所在块的局部令牌**参与 `E0207`（`arena_local:m@* ∈ Locals(B_m)`，按绑定 `m` 的块判定、不看 `seq`）与 `E0203` 块寿命判定；逃出函数按令牌种类 `arena_local:*` 报 `E0328`，防止 `m` 拆分转移后 `g(h, cur)` 误锁的同时完整保留内层块寿命防线。
   - **借链令牌集 `Loan(v)`**：由 `loan:x@seq` 形式的令牌组成，其中 `x` 是拥有 `IsExclusiveView` 类型的绑定（含 `mut []T`、`mut dyn Trait` 及含其的元组/可空/结果），`seq` 是 `x` 的代际序号（每次对 `x` 整体重赋值递增）。
     - **唯一职责**：**只用于锁（`MutBorrowed` 与 `FrozenByView`）与调用点/元组字面量祖先冲突判定，绝不参与 `E0207` / `E0328` / `E0203` 判定！**
2. **锁定判定与统一祖先冲突原则（闭环 C-B1 / C-M1）**：
   - 对任意程序点访问绑定 `target`（当前代际 `seq`）：
     - 若存在活跃的 `IsExclusiveView` 绑定（或闭包/调用预约）`y` 满足 `target ∈ Origin(y)`（不含 `arena_local:*`）**或** `loan:target@seq ∈ Loan(y)`，则 `target` 处于 **`MutBorrowed(y)` 双向独占锁**——对 `target` 的任何写/`mut`/`own`/`drop`/重借/**转移**（规则 3 #5 中的 `t`）报 **`E0202`**（例外：对 `target` 自身的整体切片头重赋值按规则 3 #4/#5 处理），任何只读访问/降级报 **`E0106`**（文案显式区分：“位置 `target` 正被独占视图 `y` 借用，借用期禁只读访问”）；
     - 否则，若存在活跃的非独占视图绑定（`[]T`/`str`/`dyn`/元素借用/`for` 绑定）`r` 满足 `target ∈ Origin(r)`（不含 `arena_local:*`）**或** `loan:target@seq ∈ Loan(r)`，则 `target` 处于 **`FrozenByView(r)`**——对 `target` 的任何写/独占重借/传给独占形参/**转移**（规则 3 #5 中的 `t`）报 **`E0202`**，只读访问合法。
   - **同语句多实参 / 元组分量统一冲突原则（闭环 C-M1，消除预约与 `I-Disjoint` 矛盾）**：
     - 同一调用的多个实参或同一元组字面量的多个分量 `a` 与 `b`（其中至少一方为独占预约）发生冲突（报 `E0106`），**当且仅当二者存在身份重合或祖先关系**，即满足以下三项之一：① 指向同一根绑定；② 一方的 `Loan` 包含另一方当前绑定的 `loan:b@seq`（或反向）；③ 任一方是**未被任何绑定持有的临时视图表达式**（如 `v.as_mut_slice()` / `v.as_slice()`），此时其底层存储 `Origin`（如 `{v}`）进入预约，从而在删除 `rootPath` 特判后精准拦截 `g(v.as_mut_slice(), v.as_slice())` 与 `g(v.as_mut_slice(), v)`。
     - **共同祖先不构成冲突**：两个已具名存活的绑定仅共享同一父借链（如均含 `loan:m`）或同一底层宿主（如 `Origin` 均为 `{v}`），例如 `merge(l, r)`、`g(rl, r)`、`g(h, cur)`、`return (h, t)`，因二者能同时存活本身已由创建锁与 `I-Disjoint` 担保，**绝不冲突**！
3. **出借绑定死亡时借链令牌自动退场（闭环 M1）**：
   - 当局部独占绑定 `m` 离开作用域或被 `return` 越出时，`loan:m@seq` 随 `m` 一起失效，**不触发 `E0207`**；而出借产物携带的存储令牌 `Origin(m)`（如 `in:s`）继续存活并锁定真正的存储宿主！
   - 典型正例 `fn head(s: mut []T) -> []T { val m: mut []T = s.slice_mut(0, 1); m[0] = 1; return m }`：`Origin(m) = {in:s}`、`Loan(m) = {loan:s}`，`return m` 时仅核对存储 `Origin(m) ∩ Locals(fn) = ∅` → **合法放行**，且调用方 `val r = head(m0)` 得到 `Origin(r) = Origin(m0)`、`Loan(r) = {loan:m0} ∪ Loan(m0)`，正确冻结 `m0`！
4. **同批统一 `mut dyn Trait`（闭环 B1-c / `D369`，见 `Q9`）**：
   - 修订 `core/03 §3.1` 第 2 条（L123）：源表达式已是 `mut dyn Trait` 时，**废止“按值转发胖指针（不叠加来源）”**，改为遵循本节完全相同的借链令牌独占重借规则（`val d2: mut dyn Tr = d` 使 `Loan(d2) = {loan:d@seq} ∪ Loan(d)`，`d` 进入 `MutBorrowed(d2)`）。自此 `mut []T` 与 `mut dyn Trait` 100% 共享同一套健全地基。

#### 规则 1：只读切片 `[]T`（共享、恒只读，零 `!ro`）
- **创建**：`v.as_slice()`、`a.as_slice()`、`s.slice(start, len)`、`v[i..j]`、`a[i..j]`、`s[i..j]`、`m[i..j]`（见 `Q5`）、`str.as_bytes()`、`arena []T.get()?`、`arena(mut) []T.get()?` 均产出 `[]T`。
- **锁语义**：令 `Origin` 中存储宿主与 `Loan` 中独占父绑定进入 **`FrozenByView`**。
- **绝对只读**：任何 `[]T`（不论 `val`/`var`，不论宿主 `val`/`var`）尝试写元素（`s[i] = rhs`、`s[i] += rhs`、`s[i].f = rhs`、`s[i].mut_m()`、`f(mut s[i])`、`s.swap(...)`）在类型层直接报 **`E0106`**（提示改用 `mut []T` / `.as_mut_slice()`）。
- **自由复制**：`val r2: []T = r1`、`var cur: []T = r1` 继承 `Origin(r1)` 与 `Loan(r1)`，无写别名风险。

#### 规则 2：独占可变切片 `mut []T`（创建入口、统一调用点原则与 `arena(mut) []T`）
- **创建入口（全部显式，零隐式构造）**：
  1. `v.as_mut_slice()`（`v: Vec<T>`）与 `a.as_mut_slice()`（`a: [N]T`）：接收者 `mut self`（宿主须可写且 `Alive`，否则 `E0106`/`E0202`），返回 `mut []T`，`Origin = PlaceRoot(self)`，`Loan = ∅`；
  2. `new stack [n]T { fill: v }`（`next/07`）：直接返回 `mut []T`，`Origin = {LocalFrame}`，`Loan = ∅`；
  3. **`arena(mut) []T.get_mut()?`（`next/04 §6.6`，见 `Q13`，闭环 C-M2 / C-m3）**：
     - **推荐方案 A（一等 `mut []T` + 全入口双向查 `active_slice_muts`）**：经核查 [`next/04 §3.1`](../../specs/reference/11_arena_domain.md#L250-L260)，`JnArenaHeader` 已内建只读切片区间表 `slice_read_count` + `active_slice_reads: (ptr, byte_len)`；对称增补 `slice_mut_count` + `active_slice_muts: (ptr, byte_len)`（0 时零开销）：
       - **正向创建登记**：`arena(mut) []T.get_mut()?` 在取得 `KR` 的同时检查 `(ptr, byte_len)` 与 `active_reads` / `active_slice_reads` / `active_muts` / `active_slice_muts` 无字节重叠（冲突返 `ArenaError.Borrowed`），随后整段登记入 `active_slice_muts`（绑定销毁时反登记并递减 `KR`），返回**真正一等的 `mut []T`**（`Origin = {arena_local:m@seq}`，受 `E0203` / `E0207` 块寿命与 `E0328` 防逃逸约束，可合法传给 `sort(m)` / `m.split_at_mut(k)`，在此路径上**正式退役 `E0325`**）；
       - **全入口反向检查（闭环 C-M2）**：同步修订 `next/04 §4.1` / `§4.2`——**全部只读入口①–④（`get`/`get_opt`/`for` 等）、单元素写入口第 1～4 类、第 6 类写检查点（`set` 等）以及 `@safe` 直访，一律在进入前按目标字节区间与 `active_slice_muts` 求交**；若命中重叠，按各自通道分流（默认轨返回 `ArenaError.Borrowed`，`@safe` 报 `RUNTIME_BORROW_VIOLATION`）；
       - **免逐元素检查点**：经该一等 `mut []T` 自身执行元素写（`m[i] = v`、`sort(m)`）不再需要逐元素写检查点（整段 `active_slice_muts` 登记已完全覆盖）；
     - 备选方案 B：维持 `E0325` 禁止整段传出，改为按借链来源追踪是否源自 `arena(mut) []T` 并在传给 `mut []T` 形参时触发 `E0325`（代价：同类型 `mut []T` 行为分裂）。
  4. 从已有 `m: mut []T` 显式重借子切片：`m.slice_mut(start, len) -> mut []T`、`m.split_at_mut(mid) -> (mut []T, mut []T)`（首版不提供 `slice_range_mut`，见 `Q5`）。
- **可写权随类型走，重绑权随绑定走**：
  - `val m: mut []T = ...`、`fn sort(m: mut []T)` 与解构 `val (l, r) = m.split_at_mut(k)`（见 `Q12`）均**天然可写元素**（`m[i] = v`、`m.swap(...)`）；
  - `var m: mut []T` / `mut m: mut []T` 仅额外开放对切片变量头自身的重赋值（`m = ...`）。
- **全语言统一调用点 `mut` 原则（闭环 M4，见 `Q3`）**：
  - **唯一规则**：调用点写 `mut` **当且仅当**满足以下两项之一：① 形参声明了 `ParamMode mut`（调用方交出可重绑的位置，如 `mut x: i64`、`mut cur: []u8`、`mut s: mut []T`）；② 从**非独占具体位置**隐式擦除产生 `mut dyn Trait`（独占借用凭空产生，如 `use_dyn(mut concrete_val)`，必须显式标 `mut` 警示调用方 `concrete_val` 被独占锁定）。
  - **已有独占视图值直接传参不写 `mut`**：当实参表达式本身已是独占视图类型（`m: mut []T`、`v.as_mut_slice()`，以及**同批拉齐的已擦除 `d: mut dyn Tr` 值**），传给 `s: mut []T` / `d: mut dyn Tr` 形参时**不写 `mut`**（`sort(m)`、`sort(v.as_mut_slice())`、`use_dyn(d)`）；
  - **预约触发条件泛化**：调用点独占预约由 `ParamMode == "mut" || IsExclusiveView(paramTy)` 共同触发（而非仅靠调用点 `mut` 关键字），确保 `g(m, m)`、`g(d, d)`、`g(r, m)`、写方法接收者 `m.swap(i, j)` 在不写 `mut` 的情况下 100% 执行排他预约检查！

#### 规则 3：独占视图完整流向分类表与通用替换/转移规则（闭环 B1-b / M1 / `Q11`）

对任意满足 `IsExclusiveView` 的值 `x`（包括 `mut []T`、`mut dyn Trait` 以及含其的元组/可空/结果），以下 16 类语法流向构成封闭全集（未列出的新通道按默认拒绝）：

| # | 语法流向（来源为 `x`） | 分类与前提 | 产出 `Origin` / `Loan` 与来源状态 |
| :-: | :--- | :--- | :--- |
| 1 | 局部绑定初始化 `val y = x`（含元组 `val t2 = t`） | **独占重借**（`x` 须 `Alive`） | `Origin(y) = Origin(x)`，`Loan(y) = {loan:x@seq} ∪ Loan(x)`；`x` → `MutBorrowed(y)` |
| 2 | 只读降级 `val r: []T = m`、`m.as_slice()`、`m[i..j]`、`m[0].as_slice()`、`val d: dyn Tr = m` | **共享重借**（`x` 不得 `MutBorrowed`） | `Origin(r) = Origin(m)`，`Loan(r) = {loan:m@seq} ∪ Loan(m)`；`m` → `FrozenByView(r)` |
| 3 | 独占子切片重借 `m.slice_mut(a, len)`、`m.split_at_mut(mid)` | **独占重借**（`m` 须 `Alive`） | `Origin = Origin(m)`，`Loan = {loan:m@seq} ∪ Loan(m)`；`m` → `MutBorrowed` |
| 4 | 常规重赋值 `x = e`（`x` 为 `var`/`mut`，`loan:x@old ∉ Loan(e)`） | **覆写切片/胖指针头（闭环 C-m1）**：无论 `x` 当前处于 `Alive`、`FrozenByView` 还是 `MutBorrowed`（均允许重绑 `var`/`mut` 头，因已借出值靠存储 `Origin` 与父 `Loan` 锁旧宿主，覆写局部胖指针头不影响旧缓冲）；`e` 本身须合法 | `x` 递增代际 `seq++`（旧 `loan:x@old` 自动过期）；`Origin(x) := Origin(e)`，`Loan(x) := Loan(e)`；旧存储 `Origin` 若无其他活跃借用即解锁；`Origin(e)` 受 `E0203` 寿命检查（**`Loan(e)` 不参与 `E0203`**） |
| 5 | **借链后代回写转移** `x = e`（`loan:x@old ∈ Loan(e)`，如 `cur = t`、`cur = cur.slice_mut(...)`、`cur = f(cur)`、`cur = pick(cur, m2)`） | **转移 / 原地收缩（`Q11=A`，闭环 C-B1）**：① **若 `e` 为具名绑定 `t`，`t` 自身必须处于 `Alive`**（无任何存活值持 `loan:t@seq` 且不在当前调用预约中，转移视同对 `t` 的 `own` 消费；否则报 **`E0202`**），成功后将 `t` 置为 **`Moved`**；② **明文豁免**：`x` 因持 `loan:x@old` 的同次拆分兄弟及其后代（如 `h`）处于 `MutBorrowed` 时，本条转移不受 `x` 被 `MutBorrowed` 限制（见下文注） | `x` 递增代际 `seq++`（旧 `loan:x@old` 过期）；`Origin(x) := Origin(e)`，`Loan(x) := Loan(e) \ {loan:x@old}`（剥除自引用，保留如 `loan:m2` 的其他父锁）；不报 `E0203`！ |
| 6 | 元组字面量分量 `(e0, e1, ...)` | **同级依次按祖先关系预约（闭环 C-M1）**：每个 `IsExclusiveView` 分量执行独占重借并按规则 0 统一祖先冲突原则登记 | 仅当后续分量与已有分量存在**同绑定 / 祖先 `loan:` 关系 / 临时值存储 `Origin` 重叠**时报 **`E0106`**（杜绝 `(m, m)`、`(m.slice_mut(0,1), m.slice_mut(1,1))`；合法放行库包装函数 `return (h, t)`！） |
| 7 | 传参给 `s: mut []T` / `d: mut dyn Tr`（已有独占值，不写 `mut`） | **调用期独占重借（`x` 须 `Alive`，`Q3=3A`，闭环 C-M1）** | 按规则 0 统一祖先冲突原则独占预约当前绑定 `x`（若实参为无绑定临时值如 `v.as_mut_slice()`，则同时预约其存储 `Origin`）；同调 `g(m, m)`/`g(r, m)`/`g(v.as_mut_slice(), v.as_slice())`/`g(v, m)` 报 `E0106`/`E0202`，拆分兄弟 `merge(l, r)`/`g(h, cur)` 合法放行；调用结束归还 |
| 8 | 传参给 `mut s: mut []T` 或从非独占位置隐式擦除至 `mut dyn Tr`（须写 `mut`） | **调用期独占重借**（调用点须写 `mut`） | 同 #7；若为 `mut s: mut []T`，还允许被调方回写 `s` 头并沿 `FlowImpl.dests` 回流 |
| 9 | 传参给只读 `s: []T` / `d: dyn Tr` | **调用期共享重借（闭环 C-M1）** | 按规则 0 统一祖先冲突原则共享预约当前绑定 `x`（若为无绑定临时值则同时预约其存储 `Origin`）；与同调独占实参存在身份/祖先/临时源冲突时报 `E0106`，`g(rl, r)` 等共同祖先合法放行 |
| 10 | 传参给 `own s: mut []T` | **`W0203` 空操作**（`D114`，`Q15`） | 语义等同 #7（调用期独占重借），不释放也不消费 |
| 11 | 传参给泛型形参 `u: U`（含隐式推断与显式 `<mut []T>`） | **静态禁止**（`B2`，`Q10`） | 一律报 **`E0515_TRAIT_BOUND_UNSATISFIED`** |
| 12 | `return e` 与 `FlowImpl` / `FlowContract` 返回及 `dests` 出参边 | **逃逸只看 `Origin`；跨函数/匿名调用保借链（闭环 C-m2）** | 逃逸检查 `Origin(e) ∩ Locals(fn) ≠ ∅` 报 `E0207`（含 `arena_local:*` 报 `E0328`，**忽略 `Loan(e)`**）。`FlowImpl` 与跨模块 `FlowContract` 增设与现行 `ret`/`dests` 同构的 `reborrowParams`：**`ret: Set<形参>`、`dests: Map<出参, Set<形参>>`**（每条边为独占还是共享由目标类型是否满足 `IsExclusiveView` 决定；元组返回按分量整体取并集，调用方解构出的分量只带共同祖先借链，按 C-M1 互不冲突）。**无 `FlowImpl` 的被调**（函数值 `fn(...)`、`dyn` 方法、trait 抽象调用）：返回值保守视作所有视图形参的重借。调用点 `val k = keep(m)` / `stash(m, mut out)` 自动将对应实参的 `{loan:m@seq} ∪ Loan(m)` 与 `Origin(m)` 赋予 `k`/`out`，令 `m` 进入 `MutBorrowed(k)`（堵死 `Q04`） |
| 13 | 闭包捕获 `fn[x](...)`（含仅读捕获与可写捕获） | **独占重借入闭包值**（`x` 须 `Alive`） | `cb` 继承 `Origin(x)` 与 `{loan:x@seq} ∪ Loan(x)`，`x` 在 `cb` 存活期持续处于 `MutBorrowed(cb)`（堵死 `Q05`）；`fn[r, m]` 在构造处撞锁报 `E0202`/`E0106`；多次调用 `cb(); cb()` 合法；逃逸 `heap fn`/`gc fn`/返回报 `E0205` |
| 14 | `mut dyn` 擦除与转发 `val d: mut dyn Tr = m` / `val d2: mut dyn Tr = d` | **独占重借**（同批改 `core/03 §3.1` 第 2 条） | `Origin(d2) = Origin(d)`，`Loan(d2) = {loan:d@seq} ∪ Loan(d)`，`d` → `MutBorrowed(d2)`（堵死 `Q01`/`Q01c`/`Q01d`） |
| 15 | 控制流合流（`if`/`match`/`catch`/`??`）与循环头 | **双轨取并集** | `Origin = ⋃ Origin_i`，`Loan = ⋃ Loan_i`（如 `if c { m1 } else { m2 }` 保守同时锁定 `m1` 与 `m2` 直至结果死亡） |
| 16 | 可空窄化 `if opt is some(m)` / `match opt { some(m) -> ... }` 与 `for x in m` | 窄化 = **独占重借**；`for` = **共享借用** | 窄化绑定 `m` 带 `loan:opt@seq`，臂内锁定 `opt`（`MutBorrowed`）；`for x in m` 绑定 `x` 带 `loan:m@seq`，循环体内 `m` 进入 `FrozenByView`（写 `m[i]` 报 `E0202`） |

> **规则 #5 借链后代回写转移的健全性归纳注记（闭环 C-B1）**：
> 在 `var cur = v.as_mut_slice(); while cur.len() > 0 { val (h, t) = cur.split_at_mut(1); h[0] = 0; cur = t }`（以及先转移后写 `cur = t; h[0] = 0` 或 `g(h, cur)`）中：
> 1. 能与 `t` 同时存活且同样持有 `loan:cur@old` 的任何绑定，按规则 3 #1/#3/#6 只可能是与 `t` 同次拆分出来的兄弟（`h`）或其后代；按不变式 `I-Disjoint`，这些兄弟及其后代与 `t` 在借链结构上天然互不相交；
> 2. 规则 #5 强制前提①（**`t` 自身须处于 `Alive`**）排除了 `t` 自己正被只读或可变借用的反例（如 `val tv: []T = t; val ev = tv[0].as_slice(); cur = t` 或 `val t2 = t.slice_mut(0, 1); cur = t`，二者均因 `t` 已被借用当场报 `E0202`）；
> 3. 因此当 `t` 置 `Moved`、`cur` 递增代际 `@new` 并接管 `t` 的区间时，新 `cur` 与一切仍存活的兄弟 `h` 依然保持 `I-Disjoint`，且二者均继续通过存储 `Origin(v)` 锁住底层宿主 `v`——全过程完全由借链结构静态归纳保证，无需任何物理区间静态求解。

#### 规则 4：废止 `splitGroup`，确立 `I-Disjoint` 不变式与白盒 `split_at_mut`（闭环 M2）

```jenny
// library/builtin/scalars.jni（MutSlice<T> 内建白盒方法；同步在 next/09 登记 disjoint_pair = "true"）
@builtin(builtin_fn, ret_view = "selfIn", disjoint_pair = "true", drops = "none")
pub fn split_at_mut(self, mid: isize) -> (mut []T, mut []T)
  requires 0 <= mid && mid <= self.len()
  ensures result.p0.len() == mid && result.p1.len() == self.len() - mid
```

- **彻底删除 `v1` 的 `splitGroup` 概念**：在双轨令牌模型下，`val (l, r) = m.split_at_mut(mid)` 产出两个 `mut []T` 绑定，二者的令牌自然为：
  - `Origin(l) = Origin(r) = Origin(m)`；
  - `Loan(l) = Loan(r) = {loan:m@seq} ∪ Loan(m)`。
  - 于是：
    - `l` 与 `r` **互不包含对方的 `loan:`**，因此 `l[0] = 10; r[0] = 20`、`merge(l, r)`、`val rl: []T = l; g(rl, r)`、`l.split_at_mut(...)` 全部**自然无冲突**；
    - `g(l, l)` 命中同一绑定键 `l` → 当场报 **`E0106`**；
    - `l`、`r` 任意一个存活期内，经 `loan:m@seq` 与 `Origin(m)` 同时锁死 `m` 与底层宿主 `v`；
    - `if c { l } else { r }` 按流向 #15 取并集（`Loan = {loan:l, loan:r, loan:m, ...}`），同时锁住 `l`、`r`、`m` 与宿主，完全健全。
- **核心不变式 `I-Disjoint`（替代组号）**：
  > 任意程序点上，任意两个同时存活且**不在同一借链上**的独占视图，其所指向的底层元素区间必**物理互不相交**。
  - **建立依据**：仅由两处守住——① 内建 `split_at_mut` 的运行期前置 `0 <= mid && mid <= self.len()`（越界报 `INDEX_OUT_OF_BOUNDS`），保证 $[0, \text{mid}) \cap [\text{mid}, \text{len}) = \varnothing$；② 元组字面量同级预约（流向 #6），禁止用户手造 `(m, m)` 或重叠切片对。
  - **巨大红利**：用户或标准库在 `split_at_mut` 之上编写的纯 Jenny 包装函数（如 `std.slice.split_first_mut(m) -> (mut []T, mut []T)?`、`chunks_mut`）返回元组时**自动保持 `I-Disjoint`**，无需把所有拆分原语塞进编译器白盒！
- **解构要求（闭环 M2 路径敏感问题）**：
  - 对类型为 `(mut []T, mut []T)` 的元组绑定 `t`，同时传两个分量给同一调用时**须先解构**：`val (l, r) = t; g(l, r)`；直接写 `g(t.p0, t.p1)` 在首版按绑定根 `t` 保守预约报 `E0106`（诊断提示先解构 `val (l, r) = t`），避免在调用点引入路径敏感预约键复杂度。
- **撤销 S4 选项 a 对独占视图分量的只读化（闭环 M3 / `Q12`）**：
  - 同步修订 `core/02 §3.5`：元组/复合值中的只读 `[]T` 分量本就由类型保证只读；对含 `IsExclusiveView`（`mut []T` / `mut dyn`）的元组解构 `val (l, r) = t`，**不再打 `!ro`**，`l`/`r` 按其类型天然可写元素（`l[0] = 10` 合法），需要重绑切片头时写 `var`。
- **单一真值源登记**：在 `next/09` 属性注册表中为 `@builtin` 登记可选键 `disjoint_pair = "true"`（标记返回二元组的两个分量物理互不相交，用于形式化标注与内建白盒约束校验）。

#### 规则 5：`!ro` / `!ef` 完整清理清单与四项非切片职责迁移（闭环 M3）

> **硬前置门控**：下表中所有面向切片的 `!ro` / `!ef` 拆除动作，**严格以 B1 借链令牌 `loan:x@seq` 落地为前提**；未落借链令牌前严禁删 `!ef`。

| 现行位置（`ownership_checker.ts`） | 现行职责 | `P-38` 落地后的处置 |
| :--- | :--- | :--- |
| `:1012` 复合视图宿主形参 `in:p!ro` | 元组/结构内 `[]T` 只读 | **删除切片部分**（`[]T` 类型已恒只读）；含 `mut []T` 的元组形参绝不打 `!ro` |
| `:1771` 模式解构 / 借用绑定 | S4 选项 a：解构出视图一律 `!ro` | **对独占视图分量撤销 S4a**（`Q12`，修复 `Q06`），只读 `[]T` 由类型保证只读 |
| `:2701` 字段投影 `w.s` | 结构体视图字段 `!ro` | **删除**（`[]T` 字段由类型保证只读；`mut []T` 字段已由 `Q4=A` 禁止） |
| `:2743` `[N][]T` 单元素 | `!ro!ef` | **删除**（类型 `[]T` 恒只读，`[N]mut []T` 已由 `Q4=A` 禁止） |
| `:3764` `str.as_bytes()` | 返回只读 `!ro` | **删除**（返回 `[]u8` 天生只读） |
| `:4085` `checkOriginWritable` 整体与 `:4073` `isMutableViewTy` | `D233` 切片权限跟随 + **4 项非切片职责** + `dyn` 归类 | 切片部分替换为类型判定；**4 项非切片职责显式迁出**：① 只读 `borrow T` guard 不可经视图写（`next/05 §4.1`）→ 经只读 guard 投射调用 `as_mut_slice(mut self)` 时由接收者可写检查直接拒绝 `E0106`；② `arena []T.get()` vs `arena(mut) []T.get_mut()` → 直接由返回类型 `[]T` vs `mut []T` 区分；③ `new stack` 的 `local:<stack>` 根 → 直接返回 `mut []T`；④ `String`/`str` 不可变 → 类型本身无写元素能力。**收窄 `isMutableViewTy`（`:4073`）**：仅认 `IsExclusiveView`（`mut []T`、`mut dyn`），不再把只读 `dyn` 算作可写视图 |
| `!ef` 全套（`:2750`/`:2909`/`:2743`/`:1812`、arena guard、`FlowImpl.retEf`/`destsEf`） | 跨别名元素冻结 | **在 B1 借链令牌落地后整块删除**：`val ev = m[0].as_slice(); m[0] = own e` / `sort(m)` 由 `loan:m@seq` 触发普通 `FrozenByView`（`E0202`）；经宿主 `Vec`/`[N]T`/`SlotBuf` 单元素下标或 `for x in outer` 派生的视图冻结宿主，阻止 `as_mut_slice()`（`E0202`），零需 `!ef` |

---

## 4. 纸面推演（L0 无悬垂安全性证明草图与 `jrt` 独立预言机）

### 4.1 静态安全双不变式

**不变式 1 `I-MutSlice`（任意程序点 $p$）**：
> 对任意底层连续存储单元 $C$（`Vec<T>` 堆缓冲、`[N]T` 栈槽、`new stack` 帧栈缓冲或 `arena(mut) []T` 块槽）及其任意有效元素下标 $i$：
> 1. 若存在一个活跃只读视图/借用绑定引用了 $C[i]$ 或 $C[i]$ 内部存储，则在该程序点**不存在**任何可对 $C[i]$ 执行写操作的活跃路径；
> 2. 若存在一个活跃的 `mut []T` 绑定 $m$ 覆盖 $C[i]$，则 $m$ 是此刻唯一可达 $C[i]$ 的活跃路径（除尚未死亡的、已经 `loan:m` 把 $m$ 锁住的更内层重借子视图外）。

**不变式 2 `I-Disjoint`（任意程序点 $p$）**：
> 任意两个同时存活且不在同一借链（彼此 `Loan` 互不包含对方 `loan:`）上的独占视图，覆盖的底层内存区间必物理互不相交。

**全 9 条入口归纳验证**：
1. **从宿主创建 `m = v.as_mut_slice()`**：要求 `v` 处于 `Alive`（无任何活跃只读/独占视图），创建后 `v` 立即进入 `MutBorrowed(m)` 双向锁 → `I-MutSlice` 成立。
2. **只读降级 / 元素视图 `val r: []T = m` / `val ev = m[0].as_slice()`**：`r`/`ev` 携带 `loan:m@seq` 与 `Origin(m)`，令 `m` 立即进入 `FrozenByView`，禁止经 `m` 写或重借（`E0202`）→ 成立（`D335`/`D337`/`Q01c` 结构性消亡）。
3. **独占重借 / `mut dyn` 转发 `val sub = m.slice_mut(...)` / `val m2 = m` / `val d2 = d`**：派生值携带 `loan:src@seq`，令 `src` 进入 `MutBorrowed` 双向锁，禁读禁写 → 成立（`D369` `Q01`/`Q01d` 消亡）。
4. **`split_at_mut` 与库包装函数**：内建 `requires 0 <= mid <= len` 建立 `I-Disjoint`；元组字面量流向 #6 阻止自造重叠对；两分量均持 `loan:m@seq` 锁死 `m` 与宿主 → `I-MutSlice` 与 `I-Disjoint` 均成立。
5. **通用重赋值与后代转移 `cur = t`**：常规赋值更换头并递增 `seq`（旧借出值仍由存储 `Origin` 与父 `Loan` 锁宿主）；后代转移要求 `t` 处于 `Alive` 并将其置 `Moved`，剥离 `loan:cur@old`，既不悬垂 `t` 的借出视图，也不破坏与兄弟 `h` 的 `I-Disjoint` → 成立。
6. **跨函数传参 `g(r, m)` / `g(m1, m2)`**：`r` 与 `m` 同源宿主无法同时创建；`r` 源自 `m` 则 `m` 已被 `loan:m` 冻结；调用点按规则 0 统一祖先冲突原则（含无绑定临时视图的存储 `Origin`）预约，`g(m, m)` / `g(v.as_mut_slice(), v.as_slice())` 报 `E0106`；`split_at_mut` 兄弟与 `g(h, cur)` 仅共享共同祖先，由 `I-Disjoint` 担保安全放行 → 成立（`D367` 消亡）。
7. **跨函数返回与出参 `val k = keep(m)` / `stash(m, mut out)`**：`FlowImpl`/`FlowContract` 记录 `reborrowParams` 边，调用点为 `k`/`out` 注入 `loan:m@seq` 锁定 `m`；局部变量派生逃逸由存储 `Origin ∩ Locals ≠ ∅` 报 `E0207` → 成立（`D369` `Q04` 消亡）。
8. **闭包捕获 `val cb = fn[m]() { ... }`**：`cb` 携带 `loan:m@seq`，在 `cb` 存活期锁死 `m`；`fn[r, m]` 在构造处撞锁 → 成立（`D369` `Q05` 消亡）。
9. **泛型实参与只读切片转存**：`IsExclusiveView` 禁止作泛型实参（`E0515`，`D370` `Q02`/`Q08`/`Q11` 消亡）；`var l: []T = xs` 类型仍为 `[]T`，所有写操作类型层直报 `E0106`（`D233` 消亡）。

### 4.2 `jrt` 独立运行期预言机：独占借用标签栈与 `EXCLUSIVE_VIOLATION`（闭环 M6 / `Q16`）

现行 `jrt` 仅在底层容器释放后报 `[STALE_REF]`，无法独立检出无释放时的双独占并发写违例（探针 `Q01d`），这会令阶段 4 C99 `restrict` 失去预言机防线。

- **机制（随 `P38-2` 交付）**：
  - 在 `jrt` 的底层缓冲载体（`Vec` 堆缓冲、`[N]T` 槽、`new stack` 帧缓冲、以及 `mut dyn` 指向的宿主 `Cell`）上维护轻量的**独占借用标签栈**（`tag_id: number`，每次创建独占视图或独占重借分配全局单调新 `tag_id` 并压栈；`split_at_mut` 将父区间替换为两个互不相交的子区间标签 `[start, start+mid)` 与 `[start+mid, end)`；只读降级记录读冻结标记；作用域出口/调用返回弹栈）；
  - 每次经独占视图（`mut []T` / `mut dyn`）读写、或经宿主/外层已压栈父标签访问被覆盖区间时，若所持 `tag_id` 不在当前有效栈顶集合中（或写操作命中活跃只读冻结标记），`jrt` 立即抛出新登记故障 **`EXCLUSIVE_VIOLATION`**（写入 `next/08`，`FaultCode` 登记，接入 `E46` 与 `fuzz`）。
- **收益**：即便检查器或代码生成存在未知逃逸/重借漏洞，即使程序从未释放内存（如 `Q01d`），`jrt` 与 fuzz 也能在第一次非法访问处 100% 独立检出，彻底兑现 SOP“每类违例 `jrt` 独立检出”要求。

---

## 5. 四张正交微矩阵（零空白格，按 `spec_change_sop.md` §3 第 1 步必填）

### 微矩阵 1：`mut []T` × 参数三态 × 方法接收者

| 位置 / 形态 | `s: mut []T`（默认借用） | `mut s: mut []T`（可重绑） | `own s: mut []T`（移交） | `jrt` 独立检出方式 |
| :--- | :--- | :--- | :--- | :--- |
| **函数形参** | 可写元素 `s[i]=v` / `s.swap`；禁重赋 `s = ...`（`E0106`）；`Q3=3A` 调用点不写 `mut`（`f(m)`），预约由 `IsExclusiveView(paramTy)` 触发，返回后归还 | 可写元素**且**可重赋 `s = s.slice_mut(...)`（回写调用方切片头）；调用点须写 `mut`（`f(mut m)`），受 `FlowImpl.dests` 回流约束 | 沿用 `D114`（`Q15`）：报 **`W0203`** 空操作警告，运行时与借链语义等同于默认 `s: mut []T` 调用期独占重借 | 绕检同源双传或滞留读/写触发 **`EXCLUSIVE_VIOLATION`**（`P38-2`）及释放后 **`[STALE_REF]`** |
| **内建只读方法** `self: []T`（`len`/`get`/`slice`/`iterate`） | ✅ 瞬时共享降级（带 `loan:s`，调用期冻结 `s`） | ✅ 瞬时共享降级（带 `loan:s`） | 不存在 `own self` 内建只读方法（用户无法声明固有方法，见矩阵 2） | 越界报 `INDEX_OUT_OF_BOUNDS`；绕检滞留读报 `EXCLUSIVE_VIOLATION` / `[STALE_REF]` |
| **内建写方法** `self: mut []T`（`swap`/`slice_mut`/`split_at_mut`） | ✅ 直接调用，按接收者类型 `mut []T` 触发独占预约（`Q3=3A` 不写 `mut`） | ✅ 直接调用，同左 | 不存在 `own self` 内建写方法（`MutSlice<T>` 全部为借用 `self`） | 越界报 `INDEX_OUT_OF_BOUNDS`；重叠/滞留写报 `EXCLUSIVE_VIOLATION` / `[STALE_REF]` |
| **用户扩展 Trait 方法** `impl Ext for mut []T` / `impl Ext for []T` | `mut []T` 专属 `self` 方法优先；无专属时仅回退 **`[]T` 的只读 `self` 方法**（`Q6=A`）；**绝不回退 `[]T` 的 `mut self` 方法**（防只读切片头写回 `mut []T` 槽！） | 同左；`mut []T` 专属 `mut self` 方法要求调用方绑定可重绑（`var`/`mut`） | `own self` 报 `W0203`（`Q15`），按独占重借转发，不消费 | `jrt` `recvNode` 按带 `mutable` 位的类型键分派；越权/滞留访问报 `EXCLUSIVE_VIOLATION` / `illtyped` |
| **自动脱壳** | ❌ 切片无自动脱壳（同 `[]T`） | ❌ 切片无自动脱壳 | ❌ 切片无自动脱壳 | 绕检当宿主解包报 `illtyped` |

### 微矩阵 2：`mut []T` × 可空 / 错误传播 / `dyn` 擦除 / 泛型约束 / 特化 `impl`

| 维度 | 规则 | 诊断码 | `jrt` 独立检出 |
| :--- | :--- | :--- | :--- |
| **可空提升** | `mut []T ⪯ mut []? T`，`null ⪯ mut []? T`，`mut []? T ⪯ []? T`；访问前须窄化（`is some(m)` / `!= null`），窄化绑定 `m` 带 `loan:opt@seq` 锁定 `opt` | 未窄化报 `E0339` / `E0345`；裸写 `mut []T?` 报 `W0304` | 未窄化解包报 `illtyped`；窄化臂内绕检改 `opt` 报 `EXCLUSIVE_VIOLATION` |
| **错误传播（`!` / `?` / `catch`）** | `mut []T ! E` 合法（如 `arena(mut) []T.get_mut() -> mut []T ! ArenaError`，`Q13=A` 返回一等 `mut []T` 并登记 `active_slice_muts`）；`?` 传播与 `catch` 合流按双轨取 `Origin` 与 `Loan` 并集 | `E0345`（通道不符）、`E0207`（局部存储逃逸）、`E0328`（arena 逃逸） | arena 冲突返 `ArenaError.Borrowed` / 失效返 `Invalid`；绕检局部逃逸报 `[STALE_REF]` |
| **栈 `dyn` 擦除与转发** | `val d: dyn Tr = m` 共享重借（带 `loan:m`，冻结 `m`）；`val d: mut dyn Tr = m` 独占重借（带 `loan:m`，锁 `m`）；`val d2: mut dyn Tr = d` 同批改为独占重借（带 `loan:d`，`Q9`）；禁 `heap dyn` / `gc dyn` | 缺 `impl` 报 `E0512`；进 `heap dyn`/`gc dyn` 报 `E0203`；复用已锁源报 `E0106`/`E0202` | `jrt.dynOf` 压入独占标签，滞留/双写报 `EXCLUSIVE_VIOLATION`，悬垂报 `[UAF]`/`[STALE_REF]` |
| **泛型约束与泛型实参** | 全部标记特征（`NonView`/`Boxable`/`ArenaStorable`/`Send`/`Sync`/`TrivialCopy`/`UniqueMove`/`SharedValue`）为 `false`；**`IsExclusiveView` 禁止作任何泛型类型实参**（隐式 `¬IsExclusiveView`，`Q10`）；不声明泛型 `Eq`/`Ord`/`Hash`（直接 `==`/`!=` 经 `mut []T ⪯ []T` 降级） | 独占视图作泛型实参（含推断 `twice(both, m)` / 显式 `id<mut []T>`）一律报 **`E0515`**；入 `Vec<mut []T>`/`heap mut []T` 报 `E0203` | 绕检在泛型体内复制独占视图写同一区间立即触发 **`EXCLUSIVE_VIOLATION`** 或 `[STALE_REF]` |
| **特化 `impl` 与孤儿规则** | 仅允许在 Trait 定义包或 `library/builtin` 写 `impl Trait for mut []T`；禁用户写固有 `impl mut []T`（注：按 `G-54` 2026-12-07 拍板更正为解析期 `E0105_PARSE_ERROR`，与 `impl []T` / `str` / `i64` 及 `R03 §1.1` / `R14` 附录 A 一致）；`implEntityKey`/`typeKey` 带 `mutable` 位，使 `impl Tr for []T` 与 `impl Tr for mut []T` 目标互不相交合法并存 | 固有 `impl` 解析期 `E0105` / 跨包孤儿 `E0513`；重叠 `E0317`；`drop` 钩子 `E0226` | `jrt` 方法分派按含 `mutable` 位的类型键区分，错派报 `illtyped` |

### 微矩阵 3：`mut []T` × 模式借用绑定 / 窄化锁 / 块出口寿命归属（`Locals(B)`）

| 维度 | 规则 | 诊断码 | `jrt` 独立检出 |
| :--- | :--- | :--- | :--- |
| **`val` 解构** | `val (l, r) = m.split_at_mut(k)` 产出两个带 `loan:m@seq` + `Origin(m)` 的独占绑定，由 **`I-Disjoint`** 保证互不冲突且均锁 `m` 与宿主；撤销 S4a（`Q12`），`l`/`r` 按类型天然可写元素，`var` 仅用于重绑头；普通 `(mut []T, i64)` 解构同理；不解构直传 `g(t.p0, t.p1)` 报 `E0106`（须先解构） | 读写已锁 `m` 报 `E0106`/`E0202`；`g(l, l)`/`g(t.p0, t.p1)` 报 `E0106` | `split_at_mut` 越界报 `INDEX_OUT_OF_BOUNDS`；绕检重叠或滞留写报 `EXCLUSIVE_VIOLATION` / `[STALE_REF]` |
| **`match` / `if is` / `guard is` 窄化** | 对 `opt: mut []? T` 写 `if opt is some(m)`：`m` 为 `mut []T`，携带 `loan:opt@seq`，臂内对 `opt` 施 `MutBorrowed` 双向独占锁 | 臂内改 `opt` 报 `E0202`，读 `opt` 报 `E0106` | 绕检置空或并发读写报 `illtyped` / `EXCLUSIVE_VIOLATION` |
| **`for` 循环** | `for x in m` 走只读借用遍历，`x` 携带 `loan:m@seq` 使 `m` 在循环体内处于 `FrozenByView`（禁写 `m[i]`）；原地修改用 `for i in 0..m.len()` | 循环体内写 `m[i]` 报 `E0202` | 绕检循环内销毁元素触发 `EXCLUSIVE_VIOLATION` / `[STALE_REF]` |
| **块出口 `Locals(B)`** | 块出口与 `return` **只检查存储 `Origin(v) ∩ Locals(B) ≠ ∅`**，**排除 `Loan(v)` 借链令牌**（闭环 M1，`fn head(s: mut []T) -> []T { val m = s.slice_mut(0, 1); m[0] = 1; return m }` 合法）；存储局部源经 `return` 逃出报 `E0207`，流入外层绑定报 `E0202` | 存储逃逸 `E0207` / `E0202`（含 `new stack` `LocalFrame` 报 `E0207`） | 绕检返回局部存储缓冲立即报 `[STALE_REF]` |

### 微矩阵 4：跨模块同名异源元素 / 类型别名展开 / 可见性等价性

| 维度 | 规则 | 诊断码 | `jrt` 独立检出 |
| :--- | :--- | :--- | :--- |
| **跨模块同名异源元素** | `mut []a.Item` 与 `mut []b.Item` 严格按元素 `declKey`（`pkg_id::mod::Item`）区分，互不兼容，且 `mut []a.Item` 不可降级为 `[]b.Item` | `E0345` | `jrt` 记录类型身份校验报 `illtyped` |
| **类型别名展开** | `type MutBytes = mut []u8`、`type MutSliceOf<T> = mut []T` 透明展开，与直写 `mut []u8` 完全等价（含 `IsExclusiveView` 泛型禁令、独占锁、降级 `MutBytes ⪯ []u8`、可空 `MutBytes? ≡ mut []? u8` 与配对 `.jni`/`.jn` 签名比对） | 配对失配 `E0114`；`heap MutBytes` 报 `E0203`；泛型代入 `id<MutBytes>` 报 `E0515` | 与直写完全一致（`EXCLUSIVE_VIOLATION` / `[STALE_REF]`） |
| **字段 / 类型可见性** | 经 `m: mut []S` 读写元素字段 `m[i].f` 同受 `P-26` `E0519` 约束；公开 `.jni` 签名中 `mut []Priv` 遵守模块可见性规则；跨模块调用经 `FlowContract` 传递 `reborrowParams` 借链边 | `E0519`（不可见字段/类型）；跨模块借链冲突 `E0106`/`E0202` | 可见性为编译期静态边界；运行期按定型后字段偏移访问，若跨模块借链遭绕检触发 `EXCLUSIVE_VIOLATION` / `[STALE_REF]` |

---

## 6. 正反例对照表（现状实测 vs `v2` 落地后）

| # | 场景代码 | 现状（`develop` `62df1396` 实测） | 落地 `P-38` `v2` 后（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| 1 | `val r = outer.as_slice(); var s = outer.as_slice(); g(r, mut s)`（`D367`） | `check` **零诊断** / `jrt` **`[STALE_REF]`** | `s` 为 `[]Vec<i64>` 不可传 `mut []Vec<i64>`（`E0345`）；改 `outer.as_mut_slice()` 当场报 **`E0202`**（`outer` 被 `r` 冻结） |
| 2 | `val m = outer.as_mut_slice(); val r: []Vec<i64> = m; g(r, m)` | 同根重借放行 → `[STALE_REF]` | `r` 持 `loan:m` 冻结 `m`，传 `m` 报 **`E0202`** |
| 3 | `val d: mut dyn Tw = outer; val ev = d.peek(); d.wipe(); ev[0]`（`D369` `Q01c`） | `check` **零诊断** / `jrt` **`[STALE_REF]`** | `ev` 持 `loan:d` 冻结 `d`，`d.wipe()` 报 **`E0202`**（`mut []T` 版同理） |
| 4 | `val d2: mut dyn Tw = d; d.wipe(); d2.wipe()`（`D369` `Q01`/`Q01d`） | `check` **零诊断** / `jrt` **静默无故障**（`Q01d`）或 `[STALE_REF]`（`Q01`） | `d2` 持 `loan:d` 锁死 `d`，`d.wipe()` 报 **`E0202`**；即使绕检，`jrt` 报 **`EXCLUSIVE_VIOLATION`** |
| 5 | `fn pass(d: mut dyn Tw) -> mut dyn Tw { return d }; val d2 = pass(d); ...; d.wipe()`（`D369` `Q04`） | `check` **零诊断** / `jrt` **`[STALE_REF]`** | `FlowImpl.reborrowParams` 为 `d2` 注入 `loan:d`，`d.wipe()` 报 **`E0202`**（`mut []T` `keep(m)` 同理） |
| 6 | `val cb = fn[d]() -> i64 { return d.wipe() }; val ev = d.peek(); cb()`（`D369` `Q05`） | `check` **零诊断** / `jrt` **`[STALE_REF]`** | `cb` 持 `loan:d` 锁死 `d`，`d.peek()` 报 **`E0106`**（`mut []T` `fn[m]` 同理） |
| 7 | `twice(both, d)` / `id<mut dyn Tm>(d)` / `id(m)`（`D370` `Q02`/`Q08`/`Q11`） | `check` **零诊断** / `jrt` **`[STALE_REF]`** | 独占视图禁作泛型实参，一律报 **`E0515`** |
| 8 | `fn f(xs: []i64) { var l: []i64 = xs; l[0] = 9 }`（`D233`） | 靠隐式 `!ro` 报 `E0106` | `[]i64` 天生只读，直接报 **`E0106`**（零 `!ro`） |
| 9 | `var v: Vec<i64> = ...; var s: []i64 = v.as_slice(); s[0] = 9`（`AF1`） | `check` 零诊断 | `[]i64` 恒只读，报 **`E0106`**（提示改用 `val s: mut []i64 = v.as_mut_slice()`） |
| 10 | `fn sort(s: mut []i64) { s.swap(0, 1) }; sort(v.as_mut_slice())` | 须写 `mut s: []i64` + `sort(mut v.as_mut_slice())`（靠 `rootPath` 特判） | `check` 零诊断、`jrt` 断言已排序（`Q3=3A`，零特判） |
| 11 | `val m: mut []i64 = v.as_mut_slice(); m[0] = 9; val n = v.len()`（原 `E0106-P26`） | `check` 零诊断 | 报 **`E0106`**（`v` 被 `m` 独占借用，提示改用 `m.len()` 或内层块） |
| 12 | `fn parse(mut cur: []u8) -> isize { cur = cur[1..cur.len()]; return cur.len() }` | 语义与写元素混写 | `check` 零诊断、`jrt` 断言长度减 1；若写 `cur[0] = 0` 立即报 **`E0106`** |
| 13 | `val (l, r) = m.split_at_mut(2); l[0] = 10; r[0] = 20; merge(l, r)`（`Q06` 改写） | 无此原语且 S4a 禁写解构切片（`Q06` 报 `E0106`） | `check` 零诊断、`jrt` 断言生效（`I-Disjoint` + 撤销 S4a）；期间读写 `m` 报 `E0106`/`E0202`，`merge(l, l)` 报 `E0106` |
| 14 | `fn head(s: mut []i64) -> []i64 { val m = s.slice_mut(0, 1); m[0] = 1; return m }`（`M1`） | 无此类型 | `check` 零诊断、`jrt` 返回 `[1]`（`Loan` 不参与 `E0207`，存储 `Origin = {in:s}` 合法） |
| 15 | `var cur = v.as_mut_slice(); while cur.len() > 0 { val (h, t) = cur.split_at_mut(1); h[0] = 0; cur = t }`（`M1`） | 无此写法 | `check` 零诊断、`jrt` 断言全清零（后代转移将 `t` 置 `Moved` 并释放旧 `loan:cur`，零 `E0203`） |
| 16 | `val buf: mut []i64 = new stack [n]i64 { fill: 0 }; buf[0] = 42` | 写 `var buf: []i64 = new stack ...` | `check` 零诊断、`jrt` 断言 `buf[0]==42`；返回 `buf` 仍报 `E0207` |
| 17 | `val m: mut []i64 = a_slice.get_mut()?; sort(m)`（`arena(mut) []i64`，`Q13=A`） | 报 `E0325`（二等切片） | `check` 零诊断、`jrt` 登记 `active_slice_muts` 并正确排序；期间并发 `s.get()?` / `s.get_mut()?` / `s.at(0).set(5)?` 返 `ArenaError.Borrowed`，`@safe s[0] = 1` 报 `RUNTIME_BORROW_VIOLATION` |
| 18 | `var out: mut []i64 = other; if true { val m = s.get_mut()?; out = m }`（`E-M1` / `E0203-N47`～`N49`） | 报 `E0203`（现行 `N47`～`N49` 实测） | 报 **`E0203`**（`arena_local:m@seq` 按 `m` 所在块保留 `E0203` / `E0207` 寿命判定；`E0203-N47`～`N49` 仅将 `m` 类型标注改为 `mut []i64`，保持报 `E0203`） |

---

## 7. 落地触点清单、`std` 迁移清单、实施拆分与回测反查

### 7.1 受影响触点清单（含全仓与 `std` 完整清点，闭环 M7）

| 层 | 具体文件 / 模块 | 改动要点 |
| :--- | :--- | :--- |
| **规范卷** | `next/00` §1.5/§1.7/附录 A、`core/01` §1.4/§2、`core/02` §2.1/§3.5/§4.3、`core/03` §1.1/§3.1（L123 `mut dyn` 改独占重借）/§3.2/§3.3/§3.7、`next/01` §1.2/§4.3（泛型 `¬IsExclusiveView`）、`next/04` §3.1/§4.1/§4.2（全部读写入口与 `@safe` 直访反向查 `active_slice_muts`，`m[i]` 免逐元素检查点）/§6.6（`Q13`）、`next/07` §0–§2、`surface/03` §2、`next/08`（`E0106` 文案区分 + `P38-2` 新增 `EXCLUSIVE_VIOLATION`）、`next/09`（`disjoint_pair`）、`next/10`（自动生成） | 新增 `mut []T` 与双轨令牌模型（含 `arena_local:m@seq`）；同批修 `mut dyn`；撤销独占视图 S4a；删 `!ro`/`!ef` 与 `as_mut_slice` 穿透特行 |
| **内建真值源** | `library/builtin/scalars.jni`（`Slice<T>` 去 `swap`，新增 `MutSlice<T>` 含 `swap`/`slice_mut`/`split_at_mut(disjoint_pair="true")`/`as_slice`/`index_place`/`index_mut_place`；`[N]T.as_mut_slice -> mut []T`；`char.encode_utf8(self, dst: mut []u8)`）、`vec.jni`（`as_mut_slice -> mut []T`）、`arena.jni`（`arena(mut) []T.get_mut -> mut []T ! ArenaError`） | 运行 `grammar-sync`、`builtin-sync`、`diag-sync`、`attr-sync` |
| **编译器前端与语义** | `core/ast.ts`（`TypeSlice.mutable?: boolean`）、`frontend/rd_parser.ts`（`parseBaseType`、LL(3) `FnTypeParam` `:877`、拒 `new mut []T`）、`sema/types.ts`（`showType`/`typeKey`/`implEntityKey`/`layoutInstKey` 带 `mutable` 位）、`sema/predicates.ts`（`IsExclusiveView` 及复合传染）、`sema/builtin_sync.ts`、`verify/decl_check/{compat,bounds,member_access,call_sig,check,decl_index}.ts`（含泛型实参 `¬IsExclusiveView` → `E0515`、`impl Ext for []T` 仅限只读 `self` 回退）、`frontend/blueprint_signature.ts` | 支持 `mut []T`、`mut []T ⪯ []T` 单向降级、`new stack` 产出 `mut []T`、关闭 `D370` |
| **所有权检查器** | `verify/ownership_checker.ts`、`verify/borrow_cfg/`（及 `FlowImpl`/`FlowContract` 序列化） | 实现**双轨 `Origin`（含 `arena_local:m@seq`）+ `Loan`（`loan:x@seq`）**、规则 0 统一祖先冲突原则、§3.3 规则 3 全 16 条流向表、`reborrowParams`（`ret`/`dests` + 无 `FlowImpl` 保守重借）、后代转移 `cur = t`（含 `t` `Alive` 前提与兄弟豁免）、统一调用点原则 `Q3=3A`（含 `mut dyn` 拉齐与 `IsExclusiveView(paramTy)` 预约触发）；按 §3.3 规则 5 完整迁移 4 项非切片职责并撤销独占视图 S4a，然后**整块删除 `!ro`、`!ef`、`retRo`/`destsRo`/`retEf`/`destsEf` 及 `as_mut_slice` `rootPath` 特判**；关闭 `D367`、`D369`、`AF1` |
| **后端与 `jrt` / `arena_rt`** | `backend/js/gen.ts`、`runtime/jrt.ts`、`runtime/arena_rt.ts` | `P38-1`：`jrt.ts` 新增 `split_at_mut`/`slice_mut` 与带 `mutable` 位 `recvNode` 分派；`arena_rt.ts` 落 `slice_mut_count`/`active_slice_muts` 及全部 `next/04 §4.2` 读写入口与 `@safe` 直访的反向求交检查（`Q13=A`，`E46` 补 `m`+`get()`/`at().set()`/`@safe` 三条反例）。`P38-2`：`jrt.ts` 落地独占借用标签栈与 `EXCLUSIVE_VIOLATION`（`Q16`）并接入 `E46` 与 `fuzz` |
| **形式化预言机（`E42`）** | `formal/JennyCore/Predicates.lean` + `formal/vectors/f1_predicates.json` | 随 `P38-2` 新增 `mut []T` / `IsExclusiveView` 谓词行与组合矩阵格（`P38-1` 期间按 SOP 暂登 `FMxx` 再清零） |
| **全仓语料与代码迁移** | ① `compiler/tests/spec_corpus/`：**42 处 / 34 文件** `mut <id>: []`、43 处 `new stack`、45 处 `arena(mut) []`、106 文件 `as_slice`/`as_mut_slice`、**15 处 `impl ... for []T`**（逐条区分重绑头 `mut self` 如 `E0106-N4` 与写元素 `mut self`）；② 语料外：**89 处** `mut <id>: []`（覆盖 `library/`、`compiler/tests/runtime/`、`benchmarks/` 16 个文件 + 规范卷）；③ `docs/design/specs/tests/{35_k0_axiom_examples,regression_catalog}.md` | **`P38-1` 强制留痕**：统计迁移中被词法锁迫使新增内层块的精确处数（`Q14`）；`P38-2` 补四张微矩阵全量正反例 + `Q01`–`Q13` 留出探针双轨（`mut []T` + `mut dyn`）锁死 |
| **`std` 接口清单同步（`P38-1` 必交）** | [`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) `v2` → `v3` | 同步改写 **18 个签名**为 `mut []T`：`std.slice`（`reverse`/`rotate_left`/`rotate_right`/`fill`/`copy_from_slice`/`sort_unstable*`/`sort*`）、`std.rand`（`Rng.fill_bytes`/`shuffle`）、`std.codec.{hex,base64}`（`encode_into`/`decode_into`）、`std.codec.varint`（`encode_u64`）、`std.io`（`Read.read(mut self, buf: mut []u8)`）；明确 `split_at_mut` 归内建 `MutSlice<T>`、`split_first_mut`/`chunks_mut` 归 `std.slice` 纯库函数 |

### 7.2 建议实施拆分（2 单串行，零中间撕裂态）
1. **`P38-1`（规范、真值源、双轨令牌主引擎、全仓迁移与 `std` 清单同步）**：
   - 同批切换规范卷、`next/00`/`08`/`09` + `library/builtin/*.jni` 生成物、`rd_parser`（LL(3)）/`decl_check`（`¬IsExclusiveView`）/`ownership_checker`（双轨 `Origin`+`Loan`、16 类流向表、同批修 `mut dyn`、`I-Disjoint`、迁出 4 项非切片职责、删 `!ro`/`!ef`）/`arena_rt`（`active_slice_muts`）/`jrt` 基础原语、全仓语料与 16 个库/测试/基准文件迁移、[`std` 接口清单](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) 18 签名同步；
   - 关闭 `D367`、`D369`、`D370`、`AF1`；在任务日志记录词法锁迫加内层块的实测处数（`Q14`）；全量门禁 `regress --full --with-cli` 全绿；
2. **`P38-2`（`jrt` 独占标签栈预言机、四张微矩阵留出级全锁与形式化 `E42` 同步）**：
   - 落地 `jrt` 独占借用标签栈与 `EXCLUSIVE_VIOLATION`（`next/08`、`E46`、`fuzz`，`Q16`）；
   - 将附录 A 16 个红队探针改写为 `mut []T` + `mut dyn` 双轨回归锁（含 `Q01`～`Q13` 全部反例与 `Q06` `split_at_mut` 解构正例），补齐四张微矩阵全量用例；
   - 同步 `formal/` 清零 `formal_lags`，同步刷新 `.agents/skills/jenny-coding/SKILL.md` 与 `benchmarks/eval/jenny_syntax_card.md`；
3. **与当前红牌清障及 `S2.8-Z` 的排期衔接（见 `Q8`）**：
   - `P-38` 复核与拍板期间，完全并行推进 `B-20261203-wave3-red-major-cleanup`（`D352`～`D362` + 退役 `T19`）；
   - `P38-1`/`2` 抢在 `S2.8-Z`（`next/04`/`next/07` 正是 P-38 触点）、`v0.2` 净版规范 `Spec-Clean` 与 `std` Wave 1A 之前落地；若清障完成时 `P-38` 仍在实施中，**不**给 `D367`/`D369`/`D370` 打临时补丁，而是正式申请延期至 `P38-1` 结构性关闭。

### 7.3 回测反查（按 `regression_catalog.md` §2）
- 触及位置：`core/01 §1.4/§2`、`core/02 §2.1/§3.5/§4`、`core/03 §1.1/§2/§3.1–§3.7`、`next/00`、`next/01 §1.2/§4.3`、`next/04 §3.1/§4/§6.6`、`next/07 §2`、`next/08`、`next/09`、`next/10`；
- 对应必回测公理：`A1`、`A2`、`A3`、`A4`、`A5`、`A6`、`A8`、`A9`、`A10`、`A12`、`A13`；
- 对应必回测套件：`E1`、`E2`、`E3`、`E4`–`E10`、`E12`–`E16`（含 `E16x`）、`E18`、`E20`、`E23`、`E24`、`E25`、`E26`、`E27`–`E29`、`E32`–`E34`、`E42`、`E46`。

---

## 8. 待用户裁定项（`P38-Q1`～`Q16`，集中一次拍板）

> **说明**：下表“作者推荐”列仅表达提案作者立场；独立评审与复核的最终立场见[附录 A §A.8](#a8-p38-q1q8-独立建议与新增待裁定项)与[附录 C §C.1 / §C.5](#c1-结论附录-a-已实质闭环新机制另有-1-blocker--2-major局部修补后可交拍板)（闭环 C-m5）。

| 编号 | 议题 | 选项 | 作者推荐 |
| :--- | :--- | :--- | :--- |
| **`P38-Q1`** | 可变切片的语法记号 | **A（推荐）**：**`mut []T`**（可空 `mut []? T`，与 `mut dyn Trait` 同构；`FnTypeParam` 用 LL(3) 区分 `mut []` 与 `mut [N]`；禁 `new mut []T`）<br>**B**：`[mut]T`（可空 `[mut]? T`，易与定长数组 `[N]T` 混淆，与 `mut dyn` 不对称） | **选 A** |
| **`P38-Q2`** | 只读 `[]T` 彻底取消宿主权限跟随（同批切换，零过渡期） | **A（唯一合法选项）**：**确认彻底废除 `!ro` 与 `AF1` 摩擦**，任何 `[]T` 恒只读，按铁律 3 同批切换全仓（`v1` 选项 B 与铁律 3 冲突已删除） | **确认 A** |
| **`P38-Q3`** | 调用点 `mut` 统一原则与 `mut dyn` 对齐 | **A（推荐）**：**调用点 `mut` ⇔ 形参 `ParamMode mut` 或从非独占位置隐式擦除为 `mut dyn`**；已有独占视图值（`mut []T` 及同批拉齐的已擦除 `mut dyn` 值）直接传给同类形参**不写 `mut`**（`sort(m)`、`sort(v.as_mut_slice())`、`use_dyn(d)`）；调用点独占预约由 `IsExclusiveView(paramTy)` 与 `ParamMode mut` 共同触发<br>**B**：强制写 `sort(mut m)` / `sort(mut v.as_mut_slice())`（保留 `as_mut_slice` `rootPath` 特判） | **选 A** |
| **`P38-Q4`** | `mut []T`（及 `IsExclusiveView`）能否作 `struct`/`enum`/`[N]T` 字段 | **A（推荐）**：**首版仅允许元组（支撑 `split_at_mut`），禁止进 `struct`/`enum`/`[N]T` 字段（报 `E0203`）**；复合类型传染 `IsExclusiveView`，复制即独占重借（规范写明与只读 `[]T` 字段不对称的理由）<br>**B**：开放 `struct`/`enum` 字段并整结构传染独占锁 | **选 A** |
| **`P38-Q5`** | `m: mut []T` 上的区间下标 `m[i..j]` 与可变子切片原语 | **A（推荐）**：**全部区间下标一律只读返回 `[]T`**；首版仅提供显式 `m.slice_mut(start, len) -> mut []T`（不设 `slice_range_mut`）<br>**B**：`m[i..j]` 对 `mut []T` 返回 `mut []T` | **选 A** |
| **`P38-Q6`** | 用户扩展 Trait `impl Ext for []T` 在 `m: mut []T` 上的点调用回退 | **A（推荐）**：**允许且仅限只读 `self` 方法回退**（`mut []T` 专属 `impl` 优先；**`impl Ext for []T` 的 `mut self` 重绑头方法绝不回退**）<br>**B**：严格不回退，要求显式 `m.as_slice().ext_fn()` | **选 A** |
| **`P38-Q7`** | 可空可变切片单向降级 `mut []? T ⪯ []? T` | **A（推荐）**：**允许**（与 `S ⪯ T ⇒ S? ⪯ T?` 一致）<br>**B**：禁止，须先窄化再降级 | **选 A** |
| **`P38-Q8`** | 与 `S2.8-Z`、`Spec-Clean`、`std` Wave 1A 的排期衔接 | **A（推荐）**：**复核通过后抢在 `S2.8-Z`、`Spec-Clean`、`std` Wave 1A 之前落地 `P-38`**（并行推进 `D352`～`D362` 清障）；若清障先结束则正式申请延期 `D367`/`D369`/`D370` 至 `P38-1` 关闭，不打临时补丁<br>**B**：先补临时补丁升格 `S2.8-Z`，`P-38` 延至 `v0.3` | **选 A** |
| **`P38-Q9`** | **双轨令牌模型（`Origin` + `Loan`）与同批修 `mut dyn`（`D369`）** | **A（推荐）**：**采纳存储 `Origin` + 借链 `loan:x@seq` 双轨模型与 §3.3 规则 3 全 16 条流向表，同批将 `core/03 §3.1` 第 2 条 `mut dyn` 转发改为独占重借，一并关闭 `D369`**<br>**B**：仅用于 `mut []T`，`D369` 另案处理（两套独占视图分裂） | **选 A** |
| **`P38-Q10`** | **独占视图能否作泛型类型实参（`D370`）** | **A（推荐）**：**首版禁止 `IsExclusiveView` 作任何泛型类型实参（隐式 `¬IsExclusiveView`，报 `E0515`），`mut dyn` 同批适用关闭 `D370`**；函数类型形参 `fn(mut []T)` 不受限<br>**B**：允许作泛型实参并引入泛型形参线性/仿射限定符（复杂度大增） | **选 A** |
| **`P38-Q11`** | **独占视图在绑定间流动是重借还是移动** | **A（推荐）**：**默认独占重借 + 借链后代回写当前绑定 `cur = t` 按转移处理（`t` 须 `Alive` 并置 `Moved`、`cur` 继承存储源并释放旧 `loan:cur`，放行经典游标推进循环）**<br>**B**：一律按移动处理（与 `D114` `own` 空操作冲突） | **选 A** |
| **`P38-Q12`** | **撤销 S4a 对独占视图分量的只读化与解构绑定可写性** | **A（推荐）**：**撤销 S4a 对独占视图分量的只读化**，令 `val (l, r) = m.split_at_mut(k)` 中 `l`/`r` 按类型天然可写元素（`l[0] = 10` 合法），重绑头才需 `var`<br>**B**：保留 S4a（将导致 `split_at_mut` 解构不可用） | **选 A** |
| **`P38-Q13`** | **`arena(mut) []T.get_mut()` 返回值是否为一等 `mut []T`** | **A（推荐）**：**是**——在 `JnArenaHeader` 对称增补 `slice_mut_count` + `active_slice_muts: (ptr, byte_len)`（与现有 `active_slice_reads` 同构），`get_mut()?` 整段登记且 `next/04 §4.2` 全部既有读写入口与 `@safe` 直访均反向求交 `active_slice_muts`（默认轨 `ArenaError.Borrowed`、`@safe` `RUNTIME_BORROW_VIOLATION`），返回一等 `mut []T` 并在该路径退役 `E0325`<br>**B**：保留 `E0325`，改为按借链来源追踪是否源自 arena（同类型能力分裂） | **选 A** |
| **`P38-Q14`** | **独占锁寿命口径** | **A（推荐）**：**首版维持词法块级锁**（对齐 `core/02` 附录 A），改进 `E0106`/`E0202` 诊断提示内层块写法；要求 `P38-1` 实测统计语料迁移中被逼加内层块的精确处数，作为后续是否追认末次使用的实证依据<br>**B**：本案同步改推末次使用放宽（扩大提案与检查器重构面） | **选 A** |
| **`P38-Q15`** | **`own` 作用于 `mut []T`** | **A（推荐）**：**沿用 `D114`：`W0203` 空操作，按独占重借传参**<br>**B**：改为错误 `E0205` | **选 A** |
| **`P38-Q16`** | **`jrt` 独占违例预言机与新故障码** | **A（推荐）**：**采纳 `jrt` 独占借用标签栈与新故障码 `EXCLUSIVE_VIOLATION`**（写入 `next/08`，随 `P38-2` 交付并纳入 `E46` 与 `fuzz`）<br>**B**：暂不加运行期独占检测（`Q01d` 类违例在 `jrt` 与 fuzz 中仍盲区） | **选 A** |

---

## 附录 A：独立红队评审报告（claude-acceptance，2026-12-03）

- **评审人：** `claude-acceptance`（非提案作者），交接单 [`T-20261203-p38-mut-slice-redteam-review`](../../../handoff/T-20261203-p38-mut-slice-redteam-review.md)
- **依据：** [规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步（独立评审 + 四张微矩阵边界预扫）
- **基线：** `develop` @ `62df1396`（含本提案 `0dd2aa1c`）；评审在独立 worktree 分支 `T-20261203-p38-mut-slice-redteam-review` 上做，未改任何现行规范卷、真值源、生成物、编译器源码或语料。
- **实测探针：** [`docs/tests/2026-12-03_p38_review_probes/`](../../../tests/2026-12-03_p38_review_probes)（16 个 `Q*.jn`，复跑：`bash docs/tests/2026-12-03_p38_review_probes/run_probes.sh .`，提交态 16/16 与头部 `expect` / `run` 一致，退出码 `0`）。`mut []T` 尚不能解析，所以探针用现行 `mut dyn` 代替——提案 §1.1、§3.3 规则 2、§7.1 都说要“完全复用 `mut dyn` 的 `exclusiveHit`”，`mut dyn` 现状就是 P-38 打算沿用的地基。

### A.1 总体结论：需修订后再拍板（建议出 `v2`）

**方向认可。** 把“窗口能否重绑”和“能否经窗口写元素”拆成两个正交维度，让 `[]T` 恒只读、`mut []T` 独占可写，是 `D233` / `D335` / `D337` / `D367` / `AF1` 连环复发的正确根因方向，符合铁律 5 的结构方案要求。`Q1`、`Q2`、`Q5`、`Q6`、`Q7` 的推荐项本评审同意。

**但当前文本不能拍板。** 提案把健全性押在“复用 `mut dyn` 的独占锁”上，而实测表明 `mut dyn` 的独占锁只锁宿主、**不锁独占视图绑定本身**：经独占视图派生、复制、返回、闭包捕获、泛型转手出来的第二条路径都不受约束，6 个探针 `check` 零诊断、`jrt` 报 `[STALE_REF]`（B1、B2）。规则 3 的 `{m} ∪ Origin(m)` 方向对，但只写了直接绑定这几种情况，返回、闭包、泛型、`dyn` 转发、`FlowImpl` 这几条通道仍是“映射后的调用方源”即拍平语义，落地后会原样重现这些漏洞。

| 级别 | 条数 | 编号 |
| :--- | :-: | :--- |
| **Blocker** | 2 | B1 独占性缺少承载者（借链令牌未定义，`mut dyn` 基线实测 6 处漏洞）；B2 写权随类型走 + 泛型替换可复制独占视图 |
| **Major** | 7 | M1 借链与存储 Origin 混用致 `E0207`/`E0203` 误拒；M2 `splitGroup` 欠定义且多余；M3 `!ro`/`!ef` 删除清单不全、S4 选项 a 与拆分解构冲突；M4 `Q3=3A` 与 `mut dyn` 调用点规则不同构、`arena(mut) []T` 派生值成二等值；M5 词法锁摩擦未量化；M6 `jrt` 无法独立检出独占违例；M7 影响面与 `std` 迁移清单低估 |
| **Minor** | 9 | m1–m9 |

**另需登记的基线既有缺陷（建议）：** B1/B2 列出的 `mut dyn` 漏洞（探针 Q01、Q01c、Q01d、Q02、Q04、Q05、Q11）与 P-38 无关，**现行规范和编译器就有**，属于新检出的 🔴 Major。按交接单范围本评审没有改台账，建议用户确认后在 [`docs/ledger/compiler.md`](../../../ledger/compiler.md) 领号登记，并决定是否并入 P-38 一起关闭（见新增 `Q9`）。

### A.2 现状断言复测

| 提案断言 | 复测结果 |
| :--- | :--- |
| §1.2-1 `D367` 探针 `check` 零诊断、`run --fn bad` 报 `[STALE_REF]`（`:8:10`） | ✅ 复现（`62df1396`） |
| §1.2-2 `E0106-N86` 报 `E0106`，修复建议同时给出 `.as_mut_slice()` 与 `var s` 两条路 | ✅ 复现 |
| §1.2-2 `E0106-P26` 零诊断 | ✅ 复现 |
| §1.2-3 `E0106-N4` 报 `E0106`“被 `d` 独占借用” | ✅ 复现；同时说明锁是**词法**的——`d.shrink()` 已是 `d` 的末次使用，之后读 `s` 仍报错（与 M5 相关） |
| §1.2-4 语料计数：`mut <id>: []` 41 处、`new stack` 43、`arena(mut) []` 45、`as_slice`/`as_mut_slice` 106 个文件 | ⚠️ 前者实测 **42 处 / 34 个文件**，其余三项一致；且只数了 `spec_corpus/`，见 M7 |
| §1.1 “`mut dyn` 创建即对宿主施加 `MutBorrowed` 双向独占锁”（`ownership_checker.ts:3462`） | ✅ 行号对；但锁只覆盖宿主，**不覆盖 `mut dyn` 绑定自身**（B1） |
| §3.1-3 `fn(mut []T)` 与 `mut dyn` 共用 `rd_parser.ts:877` 前瞻规则 | ✅ 行号对；`mut []` 需 LL(3)（m6） |
| `Q3` “`mut []T` 与 `mut dyn` 100% 同构”、可复用 `paramEffMode` | ❌ 现行 `mut dyn` 形参的调用点**必须写 `mut`**（Q03：`use1(s)` → `E0106`“调用 mut 形参 d 必须写 mut”；`paramEffMode` 在 `ownership_checker.ts:4430` 把 `mut dyn` 形参折算成 `mut` 模式）。`3A` 恰好与之相反（M4） |
| §3.1、§6 第 8 行 `cur = cur[1..]` | ❌ 现行文法 `RangeExpr = BitOrExpr , [ ( ".." \| "..=" ) , BitOrExpr ]`（next/00 附录 A），上界必填；Q07b 报 `E0105`（m1） |

### A.3 Blocker

#### B1：独占性缺少承载者——“借链令牌”未定义，所借鉴的 `mut dyn` 基线实测 6 处漏洞

**机制证据。**

- `ownership_checker.ts:2670`：标识符的来源直接拍平为绑定的 `Origin`（`for (const t of b.origin) out.add(t)`）。从视图 `x` 再派生的视图，`Origin` 里只有宿主令牌，**没有 `x` 本身**。
- [core/03 §3.1](../../specs/reference/09_views_and_origin.md) 第 2 条（L123）明文规定：源表达式已是 `dyn` / `mut dyn` 时“按值转发其胖指针（`Origin(d)` 保持不变，不叠加 `PlaceRoot(d)`）”。规范本身就允许 `mut dyn` 被复制。
- `exclusiveHit`（`:3462`）只检查“当前访问的绑定是否被某个 `mut dyn` 的 `Origin` 点名”。宿主被点名，独占视图绑定本身从不被点名。

**实测（全部 `check` 零诊断）：**

| 探针 | 写法（`d: mut dyn Tw = outer`） | `jrt` |
| :--- | :--- | :--- |
| [Q01c](../../../tests/2026-12-03_p38_review_probes/Q01c_mutdyn_single_peek_wipe.jn) | `val ev = d.peek(); d.wipe(); ev[0]`（只有一个独占视图，经它派生的只读视图不冻结它） | `[STALE_REF]` |
| [Q01d](../../../tests/2026-12-03_p38_review_probes/Q01d_mutdyn_copy_alias_noview.jn) | `val d2: mut dyn Tw = d; d.wipe(); d2.wipe()`（两个同源独占视图并存） | 无故障（违例本身无法被 `jrt` 发现，见 M6） |
| [Q01](../../../tests/2026-12-03_p38_review_probes/Q01_mutdyn_copy_alias.jn) | `val d2 = d; val ev = d.peek(); d2.wipe()` | `[STALE_REF]` |
| [Q04](../../../tests/2026-12-03_p38_review_probes/Q04_mutdyn_return_flatten.jn) | `fn pass(d: mut dyn Tw) -> mut dyn Tw { return d }`；`val d2 = pass(mut d); val ev = d2.peek(); d.wipe()` | `[STALE_REF]` |
| [Q05](../../../tests/2026-12-03_p38_review_probes/Q05_mutdyn_closure_capture.jn) | `val cb = fn[d]() -> i64 { return d.wipe() }; val ev = d.peek(); cb()` | `[STALE_REF]` |
| [Q11](../../../tests/2026-12-03_p38_review_probes/Q11_generic_id_mutdyn.jn) | `fn id<U>(x: U) -> U`；`val d2 = id(d); val ev = d2.peek(); d.wipe()` | `[STALE_REF]` |

**对 P-38 的影响。** 规则 3 给 `val r: []T = m`、`val sub = m.slice_mut(…)`、`m[0].as_slice()` 写了 `Origin = {m} ∪ Origin(m)`，方向正确，但：

1. §4 第 5 条跨函数返回写的是“将**映射后的调用方源**锁定为 `MutBorrowed`”。按现行 `FlowImpl` 映射，结果就是拍平后的宿主，等同 Q04：`fn keep(s: mut []T) -> mut []T { return s }`，`val k = keep(m)` 后 `m` 与 `k` 同时可写。
2. 规则 5.3 说闭包“与 `fn[mut x]` 同口径”，可是现行 `fn[x]` 捕获视图时复制的就是拍平后的 `Origin`，等同 Q05。
3. `dyn` 转发（`val d: mut dyn Tr = m` 之后再 `val d2 = d`）、`FlowImpl.dests` 出参（`fn stash(s: mut []T, mut out: mut []T) { out = s }`）、`FlowContract` 跨模块元数据、`?` / `catch` / `if` / `match` 合流，提案都没提到。
4. §7.1 的检查器触点只写了“泛化 `exclusiveHit` 至 `isExclusiveViewTy`”。只做这一项，`mut []T` 会完整继承上表全部漏洞；`!ef` 删除后（M3），`val ev = m[0].as_slice(); sort(m)` 一类写法也会重新放行。

**修复建议（`v2` 必写）：**

- **(a) 借链令牌。** 每个独占视图绑定 `x` 有一个 `loan:x@seq` 令牌。凡是从 `x` 派生、复制或转手出来的值，在其 `Origin` 中加入 `loan:x`（不论是只读降级还是独占重借），并保留 `x` 的存储令牌。`exclusiveHit` 与冻结判定同时认存储令牌和借链令牌。
- **(b) 流向分类表。** 对独占类型（含包含独占视图的元组、可空、错误联合）的每一种语法流向逐行规定：是“独占重借”（来源须 `Alive`，派生后来源进入 `MutBorrowed`）还是“共享重借”（来源进入 `FrozenByView`），以及加哪些令牌。流向至少包括：绑定初始化、赋值、元组字面量分量、传给 `mut []T` / `[]T` / 泛型 `U` 形参、`return`、`dests` 出参、闭包捕获、`dyn` / `mut dyn` 擦除与转发、各种合流。`FlowImpl` / `FlowContract` 要记录每条返回边是哪个形参的重借，调用点据此映射为 `loan:实参绑定 ∪ Origin(实参)`。
- **(c) 同批修 `mut dyn`。** core/03 §3.1 第 2 条“按值转发”改为“独占重借”，使 `mut dyn` 与 `mut []T` 共用同一套令牌；否则就不能说“完全复用”，§1.1 引用的“已验证范式”也不成立。

#### B2：写权随类型走 + 泛型替换 → 在只读形参位上复制出多份独占视图

**实测。** [Q02](../../../tests/2026-12-03_p38_review_probes/Q02_mutdyn_generic_dup.jn)：`fn twice<U>(f: fn(U, U) -> i64, u: U) -> i64 { return f(u, u) }`，`fn both(a: mut dyn Tw, b: mut dyn Tw)`，`twice(both, d)` → `check` 零诊断、`jrt` `[STALE_REF]`。[Q08](../../../tests/2026-12-03_p38_review_probes/Q08_generic_explicit_mut_arg.jn) 说明 `id<mut dyn Tm>(d)` 能显式实例化。[Q13](../../../tests/2026-12-03_p38_review_probes/Q13_mutdyn_generic_dup_tuple.jn) 说明泛型体内 `(x, x)` 会被 `E0211` 拦下（不透明 `U` 按可能的 `UniqueMove` 处理），但“同一只读形参传两次”与 `return x` 不会被拦。

**根因。** P-38 把写权放进类型（`s: mut []T` 是默认模式形参却可写）。泛型体对不透明 `U` 的检查是“只读借用任意多次都合法”，代入 `U = mut []T` 后，这两次只读借用就成了两份可写独占视图。`fn(mut []T, mut []T)` 这类函数类型同样可以被推断为 `fn(U, U)`。

**修复建议。** 首版禁止 `IsExclusiveView` 类型作泛型实参（含推断），按隐式约束 `¬IsExclusiveView` 报 `E0515`。函数类型 `fn(mut []T)` 的形参位不是泛型实参，不受影响。`mut dyn` 同批适用（Q08 写法将被拒），见新增 `Q10`。微矩阵 2“满足 `Eq`/`Ord`/`Hash`（当 `T` 满足）”要相应改写：`<T: Eq>` 已无法以 `mut []T` 实例化，而且 next/01 L99 本来就禁止给 `mut dyn` 自动合成 `Eq`/`Hash`。

### A.4 Major

#### M1：借链与存储 `Origin` 混为一谈 → `E0207` / `E0203` 误拒，典型游标推进写法被拒

规则 3 把局部绑定 `m` 直接放进 `Origin`，而微矩阵 3 的 `E0207` 判据是 `Origin(v) ∩ Locals(B) ≠ ∅`。于是：

- `fn head(s: mut []T) -> []T { val m: mut []T = s.slice_mut(0, 1); m[0] = 1; return m }`：`Origin = {m, in:s}`，`m ∈ Locals` → 按提案自己的规则报 `E0207`，但实际内存安全（存储根是调用方的宿主）。
- 规则 3.4“若 `m2` 声明晚于 `m`，报 `E0203`”是同一个混淆。经典游标推进写法 `var cur = v.as_mut_slice(); while … { val (h, t) = cur.split_at_mut(1); h[0] = 0; cur = t }`，`t` 声明晚于 `cur` → `E0203`。自重绑豁免又只认字面上的 `m = m.slice_mut(…)`，这条写法无路可走。
- `var m = v.as_mut_slice(); val r: []T = m; m = w.as_mut_slice()`：覆写 `m` 的头并不影响 `r`（`r` 指向 `v` 的缓冲），但“冻结期禁重赋值”会拒绝。属于完备性问题。

**建议。** 借链令牌只用于锁，不参与逃逸（`E0207` / `E0328`）和寿命先后（`E0203`）判定；出借绑定死亡时它的借链令牌直接失效，宿主由存储令牌继续锁住。规则 3.4 改写成通用替换规则：`x = e` 时 `Origin(x) := Origin(e)` 去掉 `loan:x`。`cur = t`（`t` 是 `cur` 借链上的后代）按“转移”处理：`t` 置 `Moved`，`cur` 继承 `t` 的存储来源。见新增 `Q11`。

#### M2：`splitGroup` 欠定义，而且在正确的令牌模型下是多余的

- 规则 4 只写了“组内不同分量互不冲突，但各自派生的子切片共享同一 `Origin`”，没有数据模型。现行调用点预约中，`mut` 实参只预约位置本身（`borrowRoots`，`ownership_checker.ts:3513`，来源令牌只在只读实参时并入，`:3530`），各键只有绑定名，不带路径。
- 按 B1 的借链令牌，`l`、`r` 各自只带 `loan:m` 与存储令牌，互相不点名，`merge(l, r)`、`l[0] = …; r[0] = …` 自然不冲突；`g(l, l)` 是同一个键，冲突；读写 `m` 被两者的 `loan:m` 命中。**不需要组号。**
- 健全性应该靠一条不变式而不是组号：**I-Disjoint——两个同时存活、且不在同一借链上的独占视图互不相交。** 它由两处建立：①内建 `split_at_mut` 的 `requires`；②元组 / 结构字面量的同级规则（分量 k 带 `loan:m` 后，后续分量再用 `m` 报 `E0106`）。有了它，用户在 `split_at_mut` 之上写的 `split_first_mut`、`chunks` 类包装函数返回元组也是健全的（被调方造不出重叠元组），`std.slice` 不必把所有拆分原语都做成内建。
- 不解构直接 `g(t.0, t.1)`：预约键不带路径，会误报 `E0106`。要么改成路径敏感的键，要么在规范里写明“须先解构”。
- `@builtin(…, ret_view = "selfIn")` 表达不了“两个分量互不相交”。如果保留内建特判，需要在 next/09 属性注册表或 `builtin` 表里登记（单一真值源）。

#### M3：`!ro` / `!ef` 删除清单不完整，S4 选项 a 与拆分解构直接冲突（攻击面 ⑤）

逐项核对现行全部来源：

| 来源（`ownership_checker.ts`） | 现职责 | P-38 后 |
| :--- | :--- | :--- |
| `:1012` 复合视图宿主形参 `in:p!ro` | 元组 / 结构里的 `[]T` 只读 | `[]T` 部分可删（类型已只读）；含 `mut []T` 的元组形参**不得**再打 `!ro` |
| `:1771` 模式解构 / 借用绑定 | S4 选项 a：从复合值解构出的视图一律只读 | [Q06](../../../tests/2026-12-03_p38_review_probes/Q06_tuple_destructure_ro.jn) 实测 `val (l, r) = t; l[0] = 10` 现报 `E0106`。规则 4 依赖拆分后可写，**必须对独占视图分量撤销 S4 选项 a**，core/02 §3.5“结构体/元组内 `[]T` 字段强制只读”同步改写。[Q12](../../../tests/2026-12-03_p38_review_probes/Q12_mutdyn_tuple_dup_literal.jn) 说明解构出的 `mut dyn` 绑定是 `val`，`mut self` 方法报 `E0106`；还要规定解构绑定的可写性：写元素靠类型，重绑头才需要 `var` |
| `:2701` 字段投影 `w.s` | 视图字段只读 | 可删；[Q09](../../../tests/2026-12-03_p38_review_probes/Q09_struct_slice_field.jn) 实测结构体 `[]T` 字段现行合法，`Q4A` 只禁 `mut []T` 字段，这种不对称要在规范里写明理由 |
| `:2743` `[N][]T` 单元素 | `!ro!ef` | 可删（类型） |
| `:3764` `as_bytes` | 恒只读 | 可删（返回 `[]u8`） |
| `:4085` `checkOriginWritable` 整体 | `D233` 权限跟随主体 | 对切片可整体替换为类型判定，但它还承担四项**非切片**职责，必须逐项迁出：①只读 guard `borrow T` 不可经视图写（next/05 §4.1），改成要求经只读 guard 投射调用 `as_mut_slice(mut self)` 时被接收者检查拒绝；②arena `get()` 与 `get_mut()` 的读写之分，改为由返回类型区分；③`new stack` 的 `local:<stack>` 根，改为返回 `mut []T`；④`String` / `str` 不可变。另外 `isMutableViewTy`（`:4073`）现行也把普通 `dyn` 算作可写视图，`dyn` / `mut dyn` 嵌在复合值里的读写规则要单独论证 |
| `!ef`：`:2750` / `:2909` 切片单元素、`:2743`、`:1812` `for` 元素、arena guard 绑定、`FlowImpl.retEf` / `destsEf` | 跨别名元素冻结 | **只有在 B1 借链令牌落地后才能删。** 否则 `val ev = m[0].as_slice(); sort(m)` 正是 Q01c 的翻版 |

结论：`!ro` / `!ef` 对切片部分可以全删，但前提是 B1 落地，并且上表四项非切片职责迁出、S4 选项 a 撤销。`Vec` / `[N]T` / `SlotBuf` 单元素下标、`for x in outer`、`str.as_bytes()`、结构体视图字段 `w.s` 这几条路径在上述前提下都由“宿主须 `Alive` 才能取 `as_mut_slice`”加类型只读覆盖，不再依赖标志。

#### M4：`Q3=3A` 与 `mut dyn` 现行调用点规则不同构；`arena(mut) []T` 派生的 `mut []T` 成二等值

- Q03 实测：`mut dyn` 形参现行要求调用点写 `mut`。`3A` 让 `mut []T` 不写，两者相反，提案却称“同构”。建议明确统一原则：**调用点 `mut` 只对应形参的 `ParamMode mut`（交出可重绑的位置），或者“从非独占位置隐式擦除为 `mut dyn`”（独占借用凭空产生，需要标出被借位置）；值本身已是独占视图类型（`mut []T`、已擦除的 `mut dyn` 值）时，传给同类形参不再标注。** 按这条原则，`3A` 成立，`mut dyn` 只需把“传已擦除的 `d`”一并改为不写 `mut`。
- `E0325`（arena 整段可写切片禁以 `mut` 交出）现行只在 `checkArg` 的 `mut` 实参分支里触发（`:4502`）。`3A` 之后调用点没有 `mut`，触发条件只能改成“把 arena 派生的 `mut []T` 传给 `mut []T` 形参”。这样同一个静态类型 `mut []T` 的能力会随来源不同而不同：`sort(m)` 对 arena 来源报错，对 `Vec` 来源放行。这个差别还会经泛型、`FlowImpl` 外泄，只读降级时又带 `W0306`。提案只写了“维持 `E0325`”，没说怎么维持。见新增 `Q13`。

#### M5：词法寿命锁 + `drop` 不可用 → 摩擦显著上升，提案未量化

[core/02 附录 A](../../specs/reference/08_ownership_and_borrowing.md)“借用终点”一行：规范基线是词法作用域，放宽到末次使用须走规范追认。`E0106-N4` 实测证实 `mut dyn` 锁是词法的。`drop m` 也用不了：按 `drop` 提案，对无可释放内容的值报错。于是 `val m = v.as_mut_slice(); sort(m); v.push(1)` 在整个块内被拒，只能套内层块；而现行 `E0106-P26` 的同类写法是放行的。`as_mut_slice` 绑定是 P-38 的主力新写法，这是 A 维度的主要代价，§2 只提到“须写 `m.len()`”。建议在 `Q14` 里拍板寿命口径，并要求 `P38-1` 在语料迁移时统计被迫加内层块的处数，作为是否追认末次使用的实测依据。

#### M6：`jrt` 无法独立检出独占违例，SOP“每类违例 `jrt` 独立检出”未满足

[Q01d](../../../tests/2026-12-03_p38_review_probes/Q01d_mutdyn_copy_alias_noview.jn)：两个同源独占视图并存且都写，`check` 零诊断，`jrt` 也无故障，因为没有发生释放。微矩阵的 `jrt` 列只写了 `[STALE_REF]`，而它只能发现下游的释放。§2 C 维度又承诺 C99 后端对 `mut []T` 形参用 `restrict`：检查器漏掉的别名在 C99 下是静默 UB，`jrt` 预言机和 fuzz 都发现不了。建议 `jrt` 增加“独占代际”检测：缓冲区间上维护借用标签栈，每次 `mut []T` 创建或重借压入新标签，经已弹出标签访问即报新故障（如 `EXCLUSIVE_VIOLATION`，在 next/08 登记）；`E46` / fuzz 纳入。可作为 `P38-2` 交付，见新增 `Q16`。

#### M7：影响面低估，`std` 迁移清单缺失（攻击面 3）

- `spec_corpus/` 之外，`library/`、`compiler/tests/runtime`、`benchmarks/` 与 `core/`、`next/`、`surface/` 规范卷里还有 **89 处** `mut <id>: []` 写法（库、运行期测试与基准涉及 16 个文件，其余在规范卷），§1.2 与 §7.1 都没有计入。
- 语料中 **15 处 `impl … for []T`**，其 `mut self` 方法含义会分裂：`E0106-N4` 的 `shrink(mut self) { self = self[0..0] }` 是重绑头，`Slice<T>.swap(mut self, …)`（`scalars.jni:1362`）是写元素。§7.1 没有提到这类迁移。好消息是：现存语料与库中 `fn(mut []` 函数类型写法为 **0 处**，`fn(mut []T)` 的解析含义翻转不会让现有代码静默变义。
- [`std` 模块接口清单](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) `v2` 中至少 18 个签名用 `mut s: []T` 表达“写元素”：`std.slice` 的 `reverse` / `rotate_left` / `rotate_right` / `fill` / `copy_from_slice` / `sort_unstable*` / `sort*`，`std.rand` 的 `Rng.fill_bytes` / `shuffle`，`std.codec` hex / base64 的 `encode_into` / `decode_into` 与 varint 的 `encode_u64`，`std.io` 的 `Read.read(mut self, mut buf: []u8)`；另有 `char.encode_utf8(self, mut dst: []u8)`（`scalars.jni:1323`）。这些都要改成 `s: mut []T`，按 `3A` 调用点也不再写 `mut`。`std.fmt` 现有清单没有写切片的签名，不受影响。`std.slice` 还需要定下 `split_at_mut`、`split_first_mut`、`chunks_mut` 由谁提供（按 M2，后两者可写成库函数）。建议把接口清单改版列为 `P38-1` 的同批交付物。

### A.5 Minor

- **m1** §3.1 第 4 条与 §6 第 8 行的 `cur = cur[1..]` 不能解析（Q07b `E0105`，上界必填），违反[经验教训](../../../rules/lessons.md)第 9 条；改为 `cur[1..cur.len()]` 或 `cur.slice(1, cur.len() - 1)`。
- **m2** 微矩阵 1 `own s: mut []T` 一格写“报 `W0203`（空操作）**或**改为按 `mut []T` 传参”，规则没定。建议沿用 `D114`：`W0203` 空操作，按独占重借传参（新增 `Q15`）。
- **m3** 微矩阵留有空白格：矩阵 1 `own` 列两格“—”、矩阵 2 泛型约束行 `jrt` 列“—”、矩阵 4 可见性行 `jrt` 列“—”，不符合 SOP“每张无空白格”。
- **m4** `Q2` 选项 B“保留兼容过渡期”与铁律 3 / SOP §3 第 3 步“同批切换、不留中间态”冲突，不是合法选项，建议删除。
- **m5** 没写 `IsExclusiveView` 对元组、可空、错误联合的传染，也没写“复制含独占视图的复合值 = 重借”（例如 `val t2 = t`，`t: (mut []T, i64)`）。
- **m6** 文法细节：`FnTypeParam` 的前瞻要区分 `mut [ ]`（类型 `mut []T`）与 `mut [ N ]`（`ParamMode mut` + 定长数组），需 LL(3)，`rd_parser.ts:877` 的 `isMode` 条件要相应扩展；`new mut []T …` 作类型头应明确拒绝；`impl Ext for mut []T` 的 `implEntityKey` / `typeKey` / `showType` 必须带 `mutable` 位，防止与 `[]T` 撞键。[Q07](../../../tests/2026-12-03_p38_review_probes/Q07_fntype_paren_and_double_mut.jn) 实测 `fn(mut ([]i64))`、`fn(mut mut dyn Tm)` 现行均能解析，[Q08](../../../tests/2026-12-03_p38_review_probes/Q08_generic_explicit_mut_arg.jn) 实测 `Pair<mut dyn Tm, i64>`、`type MD = mut dyn Tm`、表达式位 `id<mut dyn Tm>(d)` 均能解析，说明 `mut` 开头的类型在这些位置没有既有歧义。
- **m7** `E0106_READONLY_PARAM_MUTATION` 用来报“独占借用期内只读访问”名不副实。沿用 `mut dyn` 先例可以接受，建议至少在文案里区分。
- **m8** §1.2 的计数 41 应为 42（见 A.2）。
- **m9** `slice_range_mut(i..j)`（`Q5` 备注）要把 `Range` 值当实参，可行性没有论证。建议首版只提供 `slice_mut(start, len)`。

### A.6 攻击面逐项答复（交接单 §2）

| 攻击面 | 结论 |
| :--- | :--- |
| **1 文法** `mut []T`、`mut []? T`、`mut []T?`、`fn(mut []T)`、`fn(mut ([]T))`、`fn(mut mut []T)`、`type A = mut []T`、`val m: mut []T`、`Pair<mut []i64, i64>`、`impl Ext for mut []T` | 无 LL(k) 歧义：类型位与表达式位分离，`mut` 开头的类型在泛型实参、别名、函数类型位现行都能解析（Q07、Q08）。需补的是 m6 的 LL(3) 条件、键位带 `mutable`、`new` 类型头拒绝。`mut []T?` 沿用 `W0304` 即可 |
| **2① 重借与合流** `if c { m1 } else { m2 }`、`var sub = m1; sub = m2`、循环 | 有借链令牌时：合流取并，`m1` 与 `m2` 同时被锁（保守、健全）；重赋值后 `Origin` 按流替换，`m1` 解锁（健全）；循环头取并，`m1` 在循环内保持锁定。没有令牌时（现行拍平），这一切都不成立（B1）。规则 3.4 的 `E0203` 判据会误拒（M1） |
| **2② 自重绑** `m = f(m)`、`m = m.slice_mut(1, n)` 在 `if` / `while` 中、`m = pick(m, m2)` | 用 M1 的替换规则统一处理：去掉 `loan:m`，保留 `loan:m2`。现行文本只认字面上的自重绑，`m = f(m)` 与经 `split_at_mut` 推进都无章可循 |
| **2③ `split_at_mut`** 再拆 `l`、`rl: []T = l` 后 `g(rl, r)`、`return (l, r)`、`if c { l } else { r }`、`g(l, l)` | 有借链令牌时：再拆形成 `loan:l` 链、与 `r` 无关（健全）；`g(rl, r)` 不冲突（正确，二者不相交）；`return (l, r)` 由 I-Disjoint 保证健全；合流后同时锁 `l`、`r`；`g(l, l)` 同键报 `E0106`——前提是 `paramEffMode` 扩展到 `mut []T` 类型形参（M4）。`splitGroup` 可删（M2） |
| **2④ `3A` 与间接调用** 函数值、`dyn`、泛型 `<U>` | 函数值：预约按被调类型的形参类型判定即可，健全。泛型：**不健全**（B2，Q02、Q11），须禁止独占视图作泛型实参。`id<U>` 传 `m`：按 B2 方案报 `E0515` |
| **2⑤ 删 `!ro` / `!ef`** | 见 M3 表：前提是 B1 落地、四项非切片职责迁出、S4 选项 a 撤销 |
| **2⑥ 闭包** `fn[m]`、`cb(); cb()`、`fn[r, m]`、闭包体借元素视图后再写 | `fn[m]` 须按独占重借处理，闭包值的 `Origin` 加 `loan:m`；现行拍平捕获即 Q05 漏洞。`cb(); cb()` 无问题。`fn[r, m]`：`r` 带 `loan:m`（共享），独占捕获 `m` 时 `m` 已被冻结，报 `E0202`（正确）。外层写 `m` 被闭包的 `loan:m` 拦下；闭包体内照过程内规则处理 |
| **3 存量与 `std`** | 见 M7 |

### A.7 四张微矩阵逐格核查

| 矩阵 | 格 | 核查 |
| :--- | :--- | :--- |
| 1 | 函数形参 × 三态 | 默认 / `mut` 两列需补借链令牌（B1）与调用点原则（M4）；`own` 列规则未定（m2），`jrt` 列两格空白（m3） |
| 1 | 内建只读 / 写方法 | ✅（降级经 `loan:m` 冻结 `m`）；写方法接收者的预约方式要写明（`3A` 下没有 `mut` 标注，应按接收者类型 `mut []T` 预约） |
| 1 | 用户扩展 Trait | `impl Ext for []T` 的 `mut self`（重绑头）方法不能回退到 `m: mut []T` 上（会把只读切片头写进 `mut []T` 槽）；`Q6` 回退只能限定于只读 `self` |
| 1 | 自动脱壳 | ✅ |
| 2 | 可空提升 | ✅；`if opt is some(m)` 窄化后 `m` 应带 `loan:opt` |
| 2 | 错误传播 | 合流要按借链令牌取并（B1）；`arena(mut) []T.get_mut()` 来源见 M4 |
| 2 | `dyn` 擦除 | 擦除已有 `PlaceRoot`（健全）；`dyn` 值转发须改为重借（B1-c） |
| 2 | 泛型约束 | ❌ 须禁止独占视图作泛型实参（B2）；`Eq`/`Ord`/`Hash` 一格要改写；`jrt` 列空白（m3） |
| 2 | 特化 `impl` | ✅；键位带 `mutable`（m6） |
| 3 | `val` 解构 | ❌ 与 S4 选项 a 冲突（M3，Q06）；`splitGroup` 改为 I-Disjoint（M2） |
| 3 | 窄化 | 同矩阵 2 可空一格 |
| 3 | `for` | ✅（前提 B1：`x` 带 `loan:m`） |
| 3 | 块出口 `Locals(B)` | ❌ 借链令牌须排除在 `Locals` 判定之外（M1） |
| 4 | 跨模块同名异源 | ✅ |
| 4 | 别名展开 | ✅（Q08 说明 `type MD = mut dyn Tm` 能解析，同理） |
| 4 | 可见性 | `jrt` 列空白（m3） |
| 全部 | `jrt` 独立检出 | ❌ 独占违例本身检不出（M6） |

### A.8 `P38-Q1`～`Q8` 独立建议与新增待裁定项

| 编号 | 本评审建议 |
| :--- | :--- |
| **`Q1`** | **同意 A**（`mut []T`），附 m6 的 LL(3) 条件 |
| **`Q2`** | **同意 A**；删去选项 B（m4） |
| **`Q3`** | **有条件同意 A**：同时采纳 M4 的调用点统一原则（调用点 `mut` ⇔ 形参 `ParamMode mut` 或隐式擦除为 `mut dyn`），并同批把“传已擦除的 `mut dyn` 值”改为不写 `mut`；预约改为由形参类型触发 |
| **`Q4`** | **同意 A**（首版只允许元组）；补 m5 的传染与复制语义，并写明为什么 `[]T` 能作结构字段（Q09）而 `mut []T` 不能 |
| **`Q5`** | **同意 A**；首版只提供 `slice_mut(start, len)`，不提供 `slice_range_mut`（m9） |
| **`Q6`** | **同意 A**，但回退仅限只读 `self` 接收者；`mut self` 方法不回退（A.7 矩阵 1） |
| **`Q7`** | **同意 A** |
| **`Q8`** | **有条件同意 A**：先出 `v2` 关闭 B1、B2 及各 Major，定点复核后再拍板；`P38-1` 与 `D352`～`D362` 并行，先于 `S2.8-Z`。理由：`S2.8` 升格的 next/04、next/07 正好是 P-38 的触点（`arena(mut) []T.get_mut`、`new stack` 的结果类型），升格计划 `Q9` 的留出探针还覆盖了 `D335` / `D337` 可变切片边界，先升格再改卷会让升格验收作废。若 `v2` 在红牌清障完成时仍未拍板，建议不给 `D367` 打方案 A 临时补丁，而是把 `D367` 与新检出的 `mut dyn` 漏洞以“由 P-38 结构性关闭”为由申请批准延期 |
| **`Q9`（新增）** | **借链令牌模型与流向分类表**（B1 修复），是否同批修 `mut dyn`（core/03 §3.1 第 2 条“按值转发”改为独占重借）。**建议：采纳，同批修** |
| **`Q10`（新增）** | **独占视图能否作泛型实参**（B2）。**建议：首版禁止，报 `E0515`**；`fn(mut []T)` 函数类型形参不受限；`mut dyn` 同批适用 |
| **`Q11`（新增）** | **独占视图在绑定间流动是重借还是转移**（M1）。A：默认重借，外加“借链后代回写当前绑定 = 转移”（`cur = t` 时 `t` 置 `Moved`）；B：一律按移动处理（需另议 `own` 写法，与 `D114` 冲突）。**建议 A** |
| **`Q12`（新增）** | **撤销 S4 选项 a 对独占视图分量的只读化，并规定解构绑定的可写性**（M3，Q06、Q12）。**建议：撤销；写元素随类型，重绑头需 `var`** |
| **`Q13`（新增）** | **`arena(mut) []T.get_mut()` 返回的 `mut []T` 能否整段交给 `mut []T` 形参**（M4）。A：允许，`get_mut` 时整段登记 `active_muts`，运行期写独占由 `KR` / `active_muts` 兜底，此路径上 `E0325` 退役；B：保留 `E0325`，改为按借链来源判定（同一类型能力不一）。**建议 A**，请 next/04 维护线核实 `active_muts` 整段登记的可行性 |
| **`Q14`（新增）** | **独占锁寿命口径**（M5）。**建议：首版维持词法**（与 core/02 附录 A 一致），诊断修复建议提示改用内层块；`P38-1` 实测迁移中被迫加内层块的处数，作为是否追认末次使用的依据 |
| **`Q15`（新增）** | **`own` 作用于 `mut []T`**（m2）。**建议：沿用 `D114`，`W0203` 空操作，按独占重借传参** |
| **`Q16`（新增）** | **`jrt` 独占违例检测与新故障码**（M6）。**建议：采纳，作为 `P38-2` 交付，进 `E46` 与 fuzz** |

### A.9 `v2` 修订对账要求

`v2` 须附对账表，逐条说明 B1–B2、M1–M7、m1–m9 怎么处理；定点复核时，探针目录中的 Q01、Q01c、Q01d、Q02、Q04、Q05、Q11 改写为 `mut []T` 版，与 `mut dyn` 版一起作为留出反例，落地后应全部报错（`E0106` / `E0202` / `E0515`）；Q06 改写为 `split_at_mut` 解构正例。

---

## 附录 B：v2 修订逐项对账表（agy-code，2026-12-04）

> **说明**：本表逐条回应[附录 A](#附录-a独立红队评审报告claude-acceptance2026-12-03) 全部发现（**2 Blocker + 7 Major + 9 Minor + A.7 微矩阵核查 + 基线缺陷登记**），附录 A 原文一字未改完整保留。实测检出的基线既有 `mut dyn` 漏洞已按台账领号规则登记为 [`D369`](../../../ledger/compiler.md#d369) 与 [`D370`](../../../ledger/compiler.md#d370)。

### B.1 Blocker / Major / Minor 逐项闭环

| 编号 | 级别 | 附录 A 发现摘要 | `v2` 修订位置与落盘内容 | 状态 |
| :--- | :-: | :--- | :--- | :-: |
| **B1** | Blocker | 独占性缺少承载者（`mut dyn` 基线 6 处漏洞，`Origin` 拍平 + `core/03 §3.1` 按值转发；缺流向表与 `FlowImpl`/`FlowContract` 重借边） | **§3.3 规则 0 + 规则 3 + §7.1 + `P38-Q9`**：① 确立存储 `Origin` 与借链令牌 `Loan`（`loan:x@seq`）双轨模型，`exclusiveHit` 与 `FrozenByView` 同时检查两轨；② 写出覆盖绑定/降级/重借/赋值/后代转移/元组字面量/调用三态/泛型/`return`+`FlowImpl`+`FlowContract`（`reborrowParams`）/闭包捕获/`dyn` 转发/合流/窄化/`for` 的完整 **16 行流向分类表**；③ 同批修订 `core/03 §3.1` 第 2 条，将 `mut dyn` 转发改为独占重借；④ 基线既有漏洞已登 [`D369`](../../../ledger/compiler.md#d369) | 已闭环 |
| **B2** | Blocker | 写权随类型走 + 泛型替换可复制独占视图（`Q02`/`Q08`/`Q11`） | **§3.2 第 2 条 + 微矩阵 2 + §7.1 + `P38-Q10`**：禁止 `IsExclusiveView`（`mut []T`、`mut dyn` 及含其复合类型）作任何泛型类型实参（隐式约束 `¬IsExclusiveView`，一律报 **`E0515`**）；函数类型形参 `fn(mut []T)` 不受限；同步改写 `Eq`/`Ord`/`Hash` 口径（`mut []T` 不声明泛型 `Eq`/`Ord`/`Hash`，直比经 `mut []T ⪯ []T` 降级）；基线既有漏洞已登 [`D370`](../../../ledger/compiler.md#d370) | 已闭环 |
| **M1** | Major | 借链与存储 `Origin` 混用致 `E0207`/`E0203` 误拒（`head()` 与 `cur = t` 游标推进循环） | **§3.3 规则 0 + 规则 3 #4/#5 + 微矩阵 3 + §6 #14/#15 + `P38-Q11`**：① `Loan` 令牌严格排除在 `E0207`/`E0328`/`E0203` 之外，出借绑定死亡时 `loan:` 失效而存储 `Origin` 继续锁宿主；② 规则 3 #4/#5 建立通用替换与后代回写转移规则（`cur = t` 将 `t` 置 `Moved`、`cur` 继承存储源并剥除旧 `loan:cur`，放行经典 `while` 拆游标循环） | 已闭环 |
| **M2** | Major | `splitGroup` 欠定义且多余；不解构 `g(t.p0, t.p1)` 未定；`next/09` 元数据未登记 | **§3.3 规则 4 + §4.1 + §7.1**：① 彻底删除 `splitGroup`，以 **`I-Disjoint` 不变式**（内建 `split_at_mut` `requires` + 元组字面量同级预约）统一支撑，纯库包装函数自动健全；② 写明首版 `g(t.p0, t.p1)` 须先解构 `val (l, r) = t`（否则按根 `t` 保守报 `E0106`）；③ 在 `next/09` 登记 `@builtin(..., disjoint_pair = "true")` | 已闭环 |
| **M3** | Major | `!ro`/`!ef` 删除清单不全（漏 4 项非切片职责、`isMutableViewTy` 含 `dyn`），且 S4a 与 `split_at_mut` 解构冲突（`Q06`/`Q12`），缺 `[]T` vs `mut []T` 结构字段不对称理由 | **§3.3 规则 5（完整 7 行迁移表）+ §3.2 第 3 条 + §3.3 规则 4 + `P38-Q12`**：① 显式门控 `!ro`/`!ef` 删除于 B1 借链令牌之后；② 逐项迁出 `checkOriginWritable` 4 项非切片职责并收窄 `isMutableViewTy` 仅认 `IsExclusiveView`；③ 撤销 S4a 对独占视图分量的只读化，明确写元素随类型、重绑头需 `var`；④ 补写 `struct` 允许 `[]T`（`Q09`）而首版禁 `mut []T` 的设计理由 | 已闭环 |
| **M4** | Major | `Q3=3A` 与 `mut dyn` 现行调用点规则相反（`Q03`）；`arena(mut) []T` 派生 `mut []T` 成二等值 | **§3.3 规则 2 + `P38-Q3` + `P38-Q13`**：① 确立全语言统一调用点原则（调用点 `mut` ⇔ `ParamMode mut` 或从非独占位置隐式擦除至 `mut dyn`），同批拉齐已擦除 `mut dyn` 值不写 `mut`，预约由 `IsExclusiveView(paramTy)` 共同触发；② 核查 `next/04 §3.1` 既有 `active_slice_reads` 后，`Q13` 推荐方案 A 在 `JnArenaHeader` 对称增补 `slice_mut_count`/`active_slice_muts`，使 `get_mut()?` 返回真正一等 `mut []T` 并退役此路径 `E0325` | 已闭环 |
| **M5** | Major | 词法寿命锁 + 无 `drop` 导致摩擦上升，提案未量化 | **§1.2 第 4 条 + §2 A 维度 + §7.1/§7.2 + `P38-Q14`**：如实量化内层块摩擦代价，首版维持词法锁（对齐 `core/02` 附录 A），改进 `E0106`/`E0202` 诊断提示，并将“`P38-1` 实测统计语料迁移中被逼加内层块的精确处数”定为强制留痕项 | 已闭环 |
| **M6** | Major | `jrt` 无法独立检出独占违例（`Q01d` 静默无故障，威胁 C99 `restrict` 预言机） | **§2 B/C 维度 + §4.2 + 四张微矩阵 `jrt` 列 + §7.2 + `P38-Q16`**：设计 `jrt` 独占借用标签栈与新故障码 **`EXCLUSIVE_VIOLATION`**（登记 `next/08`，随 `P38-2` 交付并纳入 `E46` 与 `fuzz`） | 已闭环 |
| **M7** | Major | 影响面低估（漏语料外 89 处、15 处 `impl for []T` 分裂、`std` 18 签名迁移清单） | **§1.2 第 5 条 + §7.1/§7.2**：补全语料外 89 处（16 个库/测试/基准文件 + 规范卷）、15 处 `impl ... for []T` 两类分裂迁移、0 处 `fn(mut []` 确认，以及 [`std` 接口清单 `v2`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) 全部 18 签名 + `char.encode_utf8` 明细，明确清单升版与 `split_first_mut`/`chunks_mut` 归属为 `P38-1` 必交项 | 已闭环 |
| **m1** | Minor | `cur = cur[1..]` 不能解析（`Q07b` `E0105`） | **§3.1 第 6 条 + §6 #12**：已改为 `cur = cur[1..cur.len()]`（或 `cur.slice(1, cur.len() - 1)`） | 已闭环 |
| **m2** | Minor | 微矩阵 1 `own s: mut []T` 规则未定 | **§3.3 规则 3 #10 + 微矩阵 1 + `P38-Q15`**：明确沿用 `D114`，`W0203` 空操作，语义同调用期独占重借 | 已闭环 |
| **m3** | Minor | 四张微矩阵存在 4 处“—”空白格 | **§5 四张微矩阵**：已清零全部空白格（矩阵 1 `own` 列 2 格、矩阵 2 泛型约束 `jrt` 列、矩阵 4 可见性 `jrt` 列均已填实） | 已闭环 |
| **m4** | Minor | `Q2` 选项 B（过渡期）与铁律 3 冲突 | **§8 `P38-Q2`**：已删除选项 B，只保留铁律 3 同批切换确认项 | 已闭环 |
| **m5** | Minor | 未写 `IsExclusiveView` 对元组/可空/错误联合传染及复合值复制=重借 | **§3.2 第 1 条 + §3.3 规则 3 #1**：已完整补写传染定义与复合值复制即独占重借规则 | 已闭环 |
| **m6** | Minor | `FnTypeParam` 需 LL(3) 区分 `mut []` vs `mut [N]`；禁 `new mut []T`；键位须带 `mutable` 位 | **§3.1 第 3～5 条 + §7.1**：已全部明文规定 | 已闭环 |
| **m7** | Minor | `E0106` 文案应区分只读写与独占借用期只读访问 | **§3.3 规则 0 第 2 条 + §7.1**：已明确在 `next/08` 文案中区分两类提示 | 已闭环 |
| **m8** | Minor | §1.2 语料计数 41 应为 42（34 文件） | **§1.2 第 5 条 + §7.1**：已更正为 42 处 / 34 个文件 | 已闭环 |
| **m9** | Minor | 去掉未论证可行性的 `slice_range_mut(i..j)` | **§3.3 规则 2 第 4 条 + `P38-Q5`**：已删除 `slice_range_mut`，首版仅提供 `slice_mut(start, len)` | 已闭环 |

### B.2 A.7 微矩阵核查项复核摘要

- **矩阵 1**：补充借链令牌与 `Q3=3A` 原则；写方法接收者按类型 `mut []T` 预约；`Q6` 回退显式限定为只读 `self` 方法（`mut self` 绝不回退）；`own` 列全部定规且无空白。
- **矩阵 2**：窄化带 `loan:opt`；错误传播双轨取并 + `arena(mut) []T` `Q13=A`；`dyn` 转发改为独占重借；泛型实参禁 `IsExclusiveView`（`E0515`）并改写 `Eq`/`Ord`/`Hash`；`impl` 键带 `mutable` 位。
- **矩阵 3**：`val` 解构撤销 S4a 并改为 `I-Disjoint`；`for` 绑定带 `loan:m`；块出口 `Locals(B)` 显式排除 `Loan` 仅查存储 `Origin`。
- **矩阵 4**：跨模块经 `FlowContract` 传递 `reborrowParams`；补实可见性行 `jrt` 列。
- **四矩阵共性**：全量 `jrt` 列接入 `EXCLUSIVE_VIOLATION`（`P38-2`）。

### B.3 A.9 留出探针与基线缺陷闭环说明

- 基线既有 `mut dyn` 漏洞已独立登记 [`D369`](../../../ledger/compiler.md#d369)（探针 `Q01`/`Q01c`/`Q01d`/`Q04`/`Q05`）与 [`D370`](../../../ledger/compiler.md#d370)（探针 `Q02`/`Q08`/`Q11`），未修改任何现行规范卷、真值源、生成物、编译器源码或回归语料；
- `P38-2` 将把探针目录中 `Q01`/`Q01c`/`Q01d`/`Q02`/`Q04`/`Q05`/`Q11` 的 `mut []T` 版与 `mut dyn` 版一起作为必过反例锁死，并将 `Q06` 改写为 `split_at_mut` 解构正例。

---

## 附录 C：v2 定点复核报告（claude-acceptance，2026-12-04）

- **复核人：** `claude-acceptance`（非 `v2` 修订作者），交接单 [`T-20261204-p38-v2-recheck`](../../../handoff/T-20261204-p38-v2-recheck.md)
- **依据：** [规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 2 条（修订后定点复核）
- **基线：** `develop` @ `4ff72a07`（`P-38 v2` + `D369` / `D370` 登记），独立 worktree 分支 `T-20261204-p38-v2-recheck`；未改任何现行规范卷、真值源、生成物、编译器源码或语料。
- **实测：** 附录 A 的 16 个探针在 `4ff72a07` 上复跑，`run_probes.sh` 23 行全部符合、退出码 `0`（基线未变）。`mut []T` 仍不能解析，`v2` 新机制只能做纸面攻防，下文反例均为按 `v2` 条文逐步推导。

### C.1 结论：附录 A 已实质闭环；新机制另有 1 Blocker + 2 Major，局部修补后可交拍板

1. **附录 A 闭环核查：通过。** 逐条对照附录 B 与正文，B1–B2、M1–M7、m1–m9 均已写进正文相应位置，没有“只在对账表声明闭环”的空头条目（C.2）。附录 A 原文与 `64078d57` 逐字一致（只有附录间分隔线不同）。四张微矩阵零空白格。`Q1`～`Q16` 覆盖附录 A 提出的全部新增裁定项。
2. **新机制攻防：发现 1 个 Blocker、2 个 Major、5 个 Minor**（C.3–C.5）。都是规则 3 流向表与 `Q13` 方案的条文缺口或自相矛盾，修补都是局部文本修订，**不改变任何 `Qx` 的选项与推荐**。
3. **签发建议：v2 暂不能无条件签发。** 由作者按 C.3–C.5 出 `v2.1` 局部修订，复核线逐条确认后即可交用户集中拍板 `P38-Q1`～`Q16`；这一轮不需要再做全量复核。如果用户希望先定方向，也可以现在就按推荐项拍板 `Q1`～`Q16`，条件是 `v2.1` 修补确认通过前不开工 `P38-1`。

### C.2 附录 A 逐项落盘核查

| 附录 A 编号 | 正文落盘位置 | 核查 |
| :--- | :--- | :--- |
| B1 | §3.3 规则 0（双轨 `Origin` / `Loan`）、规则 3（16 行流向表）、规则 0 第 4 条（同批改 core/03 §3.1 第 2 条）、§7.1 检查器触点 | ✅ 已落盘；流向表本身的缺口见 C.3、C.4-1、C.5-2 |
| B2 | §3.2 第 2 条（隐式 `¬IsExclusiveView` → `E0515`，`mut dyn` 同批）、微矩阵 2、`Q10` | ✅ |
| M1 | 规则 0 第 3 条（`Loan` 不参与 `E0207` / `E0328` / `E0203`）、规则 3 #4 / #5、微矩阵 3、§6 #14 / #15 | ✅ 已落盘；#4 / #5 条文问题见 C.3、C.5-1 |
| M2 | 规则 4（删 `splitGroup`、`I-Disjoint`、须先解构、`next/09` `disjoint_pair`） | ✅ 已落盘；与规则 3 #6 / #7 / #9 矛盾，见 C.4-1 |
| M3 | 规则 5 七行迁移表、规则 4 撤销 S4a、§3.2 第 3 条不对称理由、`Q12` | ✅ |
| M4 | 规则 2 统一调用点原则与预约触发条件、`Q3`、`Q13` | ✅ 已落盘；`Q13` 方案缺反向检查，见 C.4-2 |
| M5 | §1.2 第 4 条、§2 A 维度、§7.2 强制留痕、`Q14` | ✅ |
| M6 | §4.2 `jrt` 独占标签栈与 `EXCLUSIVE_VIOLATION`、四张矩阵 `jrt` 列、`Q16` | ✅ |
| M7 | §1.2 第 5 条、§7.1 全仓迁移行与 `std` 清单 `v3` 行 | ✅ |
| m1–m9 | §3.1 第 3～6 条、§6 #12、规则 3 #10、§5、§8 `Q2` / `Q5`、规则 0 第 2 条 | ✅ 全部落盘 |
| A.7 微矩阵 | §5 四张矩阵 | ✅ 零空白格（按 `\| — \|` / 空格扫描为 0） |

### C.3 Blocker

#### C-B1：规则 3 #5“借链后代回写转移”没要求被转移绑定处于 `Alive`，按条文可造出“独占写 + 存活只读视图”

**条文。** #5 只规定“若 `e` 为具名绑定 `t`，将 `t` 置为 `Moved`”，前提只讨论了 `x` 一侧的借链，没要求 `t` 当时未被借用。表内前提（“须保证无除 `e` 外的其他存活绑定仍持有 `loan:x@old`”）与表后注记（“即使 `h` 仍活着……无需任何特判即可 100% 健全放行”）还互相矛盾。

**反例（`m: mut []Vec<i64>` 来自 `v.as_mut_slice()`）：**

```text
var cur: mut []Vec<i64> = v.as_mut_slice()
val (h, t) = cur.split_at_mut(1)
val tv: []Vec<i64> = t            // #2：tv 持 loan:t、loan:cur@0；t 进入 FrozenByView(tv)
val ev: []i64 = tv[0].as_slice()  // 元素视图，同样持 loan:t
cur = t                           // #5：Loan(t) ∋ loan:cur@0 → 转移；t 置 Moved；cur 升为 @1，Loan(cur) = ∅
var e: Vec<i64> = Vec.new()
cur[0] = own e                    // 规则 0 第 2 条：没有存活值持 loan:cur@1，cur ∉ 任何 Origin → 放行
return ev[0]                      // 悬垂：ev 指向的元素已被析构（[STALE_REF] 等价）
```

`tv` / `ev` 只锁 `t`（已 `Moved`）与 `cur@0`（已过期），`cur@1` 不受任何锁约束。`t.slice_mut(…)` 的后代存活时同理（`val t2 = t.slice_mut(0, 1); cur = t; cur[0] = …; t2[0]` 是两个可写别名）。

**修法（`v2.1` 必改）：**

1. #5 增加前提：**被转移的具名绑定 `t` 须处于 `Alive`**（没有任何存活值持 `loan:t@seq`，也不在本次调用的预约里），否则报 `E0202`。转移视同对 `t` 的 `own`，规则 0 第 2 条的锁判定列表要写明包含“转移”。
2. 删掉表内“须保证无其他存活绑定持有 `loan:x@old`”这一前提，改成明文豁免：**`x` 因持 `loan:x@old` 的兄弟（如 `h`）处于 `MutBorrowed` 时，#5 的转移不受此限**。理由：能与 `e` 同时持有 `loan:x@old` 的存活值，只可能是与 `e` 同次拆分得到的兄弟及其后代；在第 1 条前提下，它们与 `e` 的区间由 `I-Disjoint` 保证不相交。否则 §6 #15 的经典循环会被 #4 的“`x` 正被 `MutBorrowed` 报 `E0202`”拦下。
3. 表后注记改写为上述论证，删去“检查器只需验证 `cur` 与 `h` 依然满足 `I-Disjoint`”这类检查器做不到的表述（物理区间不相交不是静态可判定事实，只能由借链结构归纳得出）。

### C.4 Major

#### C-M1：规则 3 #6 / #7 / #9 的预约集合与规则 4 / `I-Disjoint` 的放行承诺自相矛盾

- #7 规定独占实参预约 `res.mut ∪= {x} ∪ Origin(x) ∪ Loan(x)`，#9 规定只读实参预约 `res.read ∪= {x} ∪ Origin(x) ∪ Loan(x)`；#6 规定元组字面量后续分量“引用同 `x` 或**重叠 `Loan`**”报 `E0106`。
- 拆分兄弟 `l`、`r` 的 `Origin` 都是 `{v}`，`Loan` 都是 `{loan:m}`。按上述条文：`merge(l, r)` 第二个实参撞上 `v` 与 `loan:m` → `E0106`；`g(rl, r)`（`rl: []T = l`）撞上 `v`、`loan:m` → `E0106`；`g(h, cur)`（转移之后）撞上 `v` → `E0106`；库包装函数里的 `return (h, t)` 因“重叠 `Loan`”被 #6 拒绝。规则 4、§6 #13 和 `I-Disjoint`“巨大红利”一段却承诺这些全部放行。实施者无法同时满足两边。
- **修法：** 用一条原则统一 #6 / #7 / #9 与规则 0 第 2 条的冲突判定——**只有祖先关系才算冲突**：同一绑定，或一方的 `Loan` 含另一方绑定的 `loan:`。**共同祖先**（两方都含 `loan:m`，或 `Origin` 同为 `{v}`）不算冲突，因为它们能同时存活本身就已由创建时的锁检查与 `I-Disjoint` 担保。存储 `Origin` 只在实参是**未被任何绑定持有的临时值**时进入预约，例如 `g(v.as_mut_slice(), v.as_slice())`：这正好补上删除 `rootPath` 中 `as_mut_slice` 特判之后宿主级冲突的检出点。`D367` 类的 `g(r, m)` 依旧被拦：`r`、`m` 同源时根本不能同时创建；`r` 由 `m` 派生时 `r` 含 `loan:m`，属祖先关系。

#### C-M2：`Q13=A` 只写了 `get_mut` 创建时的重叠检查，现有读写入口不查 `active_slice_muts`，安全性比现状倒退

- **现状**（[next/04](../../specs/reference/11_arena_domain.md) §4.1 / §4.2 L366–L375）：只读入口①–④“进入仅查 `active_muts`”；整段 `val m = s.get_mut()?` 属第 5 类，“不入 `active_muts`”，靠 **`m[i] = v` 每次写入过 `&m.ptr[i]` 写检查点**（查 `active_reads` / `active_slice_reads`）兜底。所以现状下 `val r = s.get()?` 与 `m` 并存时，`m` 的写入会在检查点上报 `ArenaError.Borrowed` / `RUNTIME_BORROW_VIOLATION`。
- **`Q13=A` 之后：** `m` 是一等 `mut []T`，传进 `sort(m)` 后，被调方的写入是普通切片写，**不再经过逐元素检查点**；而方案只规定 `get_mut` 创建时与四张表比对，没有规定**其余入口反过来查 `active_slice_muts`**。反例：
  - `val m = s.get_mut()?; val r: []i64 = s.get()?; sort(m); r[0]`：`s.get()?` 只查 `active_muts`，放行；`sort` 在 `r` 存活期改写同一区间，违反 `I-MutSlice` 第 1 条，C99 `restrict` 前提失效；
  - `val m = s.get_mut()?; s.at(0).set(5)?; m[0]`：`set` 走第 6 类检查点，只查 `active_muts` 与 `active_reads` / `active_slice_reads`，放行，形成两条写路径；
  - `@safe` 直访 `s[i] = v`、第 1～4 类单元素 `mut` 借用，以及 `for x in s` 同理。
- **修法：** `Q13=A` 的条文须写明：**next/04 §4.2 全部只读入口①–④、写入口第 1～4 类、第 6 类写检查点与 `@safe` 直访，一律按字节区间与 `active_slice_muts` 求交，冲突时按各自通道分流（默认轨返回 `ArenaError.Borrowed`，`@safe` 报 `RUNTIME_BORROW_VIOLATION`）**；同时写明 `m` 自身的元素写入不再需要逐元素检查点（整段登记已覆盖）。§7.1 `next/04` 触点要列出 §4.1 / §4.2 的这些改写，`E46` 补上述三条反例的运行期用例。仍推荐 `Q13=A`。

### C.5 Minor

- **C-m1** 规则 3 #4 一格写“仍允许**或**按 §3.3-M1 递进 `seq`”，规则未定；而且 `x` 被 `MutBorrowed` 时整体重赋值报 `E0202`、被 `FrozenByView` 时却允许，口径不一。覆写独占视图的头不会影响已借出值所指的缓冲（它们靠存储 `Origin` 锁宿主），建议两种状态都允许，统一为 `seq++` 后旧 `loan:x@old` 失效。
- **C-m2** 规则 3 #12 的 `reborrowParams` 没写数据结构。建议与现行 `FlowImpl` 的 `ret` / `dests` 同构，即 `ret: Set<形参>`、`dests: Map<出参, Set<形参>>`，重借是独占还是共享由边的目标类型是否 `IsExclusiveView` 决定。元组返回按整体并集处理（保守但健全：调用方解构出的分量只带共同祖先借链，按 C-M1 原则互不冲突）。还须补一句：**没有 `FlowImpl` 的被调**（函数值 `fn(...)`、`dyn` 方法、trait 抽象调用）返回值取全部视图形参的重借（保守）。
- **C-m3** `arena(mut) []T.get_mut()?` 的结果按 next/04 取 `Origin = {m}`，即存储令牌就是绑定 `m` 本身。按规则 0 第 2 条，“`target ∈ Origin(y)`”会让拆分兄弟 `h` 把转移后的 `cur` 判为 `MutBorrowed`，`g(h, cur)` 误拒，又回到了 M1 那种混用。建议给 arena 局部根单设一种令牌（如 `arena_local:m@seq`），只参与 `E0328` 逃逸判定，不参与对绑定 `m` 的锁判定。
- **C-m4** [`D370`](../../../ledger/compiler.md#d370) 详情卡“归属”一行链接到不存在的 `next/01_generics_and_traits.md`，实际文件名是 `next/01_traits_and_generics.md`。`docs_audit` 不扫台账，所以没报出来。其余核对无误：`D369` / `D370` 的总览行与详情卡编号一致，现象与探针一一对应（`D369`：Q01 / Q01c / Q04 / Q05 报 `[STALE_REF]`、Q01d 静默；`D370`：Q02 / Q11 报 `[STALE_REF]`、Q08 可实例化），复现命令可跑，状态轨迹与领号记录齐全。
- **C-m5** §8 表“建议”列把复核结论写在了复核之前：`Q3`“评审有条件同意，已满足全部条件”、`Q8`“评审同意”（附录 A 是有条件同意）、`Q13`“已核实”。建议改回作者推荐的口径，最终评审立场以本附录为准：`Q3` 条件已满足；`Q8` 同意；`Q13` 待 C-M2 修补后同意。

### C.6 交接单 §2 攻防点逐项答复

| 攻防点 | 结论 |
| :--- | :--- |
| #4：`var m = v.as_mut_slice(); val r: []T = m; m = w.as_mut_slice()` | 健全：`r` 靠 `Origin = {v}` 继续冻结 `v`，`loan:m@0` 过期后只解除对新 `m`（指向 `w`）的约束，新 `m` 与 `r` 不相交。若 `m` 来自形参（`var m: mut []T = s`，`Origin(m) = {in:s}`、`Loan(m) = {loan:s}`），`r` 带 `loan:s` 与 `in:s`，重赋 `m` 后照样锁住 `s`。条文二义见 C-m1 |
| #5：`cur = t; h[0] = 0`（先转移后写 `h`） | 健全：`h` 只持过期的 `loan:cur@0`，与新 `cur` 在 `I-Disjoint` 下不相交。需要 C-B1 第 2 条的明文豁免才能放行 |
| #5：`h` 留到下一轮 / `cur` 下一轮再被覆盖 | 健全：下一轮的 `cur` 是上一轮 `t` 的子区间，与旧 `h` 不相交；`keep = h` 存进外层绑定时，`Loan` 不参与 `E0203`，存储 `Origin` 仍是 `v` |
| #5：`g(h, cur)` | 健全，但按 #7 现文误报 `E0106`（C-M1） |
| #5：`val sub = cur.slice_mut(1, n); val r: []T = cur; cur = sub` | 被现有规则拦下：`sub` 存活时 `cur` 处于 `MutBorrowed`，创建 `r` 报 `E0106`；两步对调则 `cur` 被冻结，`slice_mut` 报 `E0202`。真正的缺口是“被转移的 `t` 自己被借着”，见 C-B1 |
| #12：返回 `(mut []T, mut []T)` / `mut []T ! E` / `dests` 出参 | 按并集处理表达力足够且健全（错误载荷禁含视图，`! E` 只涉及成功通道），数据结构与无 `FlowImpl` 的被调要写明（C-m2） |
| `Q13=A` 与 `sort(m)` / `m.split_at_mut(k)` / 并发 `get()` / 并发 `get_mut()` / `arena_drop` | `sort` / `split_at_mut` 由整段登记覆盖；并发 `get_mut()` 由创建时检查覆盖；`arena_drop` 由 `KR` 延迟释放覆盖；**并发 `get()`、`s.at(i)` 单对象写与 `@safe` 直访未覆盖**（C-M2） |
| `D369` / `D370` 台账 | 准确，仅一处断链（C-m4） |

### C.7 `v2.1` 对账要求

作者对 C-B1、C-M1、C-M2、C-m1～C-m5 逐条给出处理结果（附录 D 对账表即可）。复核线只核这 8 条与它们牵动的正文位置，确认后签发“可交用户集中拍板 `P38-Q1`～`Q16`”。

---

## 附录 D：v2.1 局部修订逐项对账表（agy-code，2026-12-04）

> **说明**：本表逐条回应[附录 C](#附录-cv2-定点复核报告claude-acceptance2026-12-04) 新检出的 8 项局部问题（**1 Blocker + 2 Major + 5 Minor**），附录 A / B / C 原文均完整保留一字未改，不改变 `P38-Q1`～`Q16` 任何选项与作者推荐。

| 编号 | 级别 | 附录 C 发现摘要 | `v2.1` 修订位置与落盘内容 | 状态 |
| :--- | :-: | :--- | :--- | :-: |
| **C-B1** | Blocker | 规则 3 #5 借链后代回写转移未要求被转移绑定 `t` 处于 `Alive`，且表内前提与表后注记自相矛盾 | **§3.3 规则 0 第 2 条 + 规则 3 #5 + 表后注记 + §8 `P38-Q11`**：① 规则 0 第 2 条将“转移”纳入 `MutBorrowed` 与 `FrozenByView` 锁判定；② 规则 3 #5 增加强制前提①：**被转移具名绑定 `t` 自身必须处于 `Alive`**（无存活 `loan:t@seq` 且不在当前预约中，否则报 `E0202`，直接拦截 `val tv: []T = t; cur = t`）；③ 删除“无其他存活绑定持 `loan:x@old`”矛盾前提，改为明文豁免 `x` 因同次拆分兄弟持 `loan:x@old` 的 `MutBorrowed`；④ 改写表后注记为纯借链结构 + `I-Disjoint` 静态归纳论证 | 已闭环 |
| **C-M1** | Major | 规则 3 #6 / #7 / #9 将存储 `Origin` 与共同祖先借链全放入预约，导致 `merge(l, r)`、`g(rl, r)`、`g(h, cur)`、`return (h, t)` 与规则 4 / `I-Disjoint` 矛盾 | **§3.3 规则 0 第 2 条 + 规则 3 #6 / #7 / #9**：确立**统一祖先冲突原则**——仅身份重合、一方 `Loan` 含另一方当前 `loan:`、或无绑定临时视图实参（如 `v.as_mut_slice()`）的底层存储 `Origin` 重叠才冲突报 `E0106`；共同祖先（同含 `loan:m` 或同存储 `Origin = {v}`）绝不冲突，同步落盘至 #6 元组分量、#7 独占实参、#9 只读实参 | 已闭环 |
| **C-M2** | Major | `Q13=A` 只写了 `get_mut()` 创建时重叠检查，未规定 `next/04 §4.2` 既有读写入口与 `@safe` 直访反向查 `active_slice_muts` | **§3.3 规则 2 第 3 条 + §6 #17 + §7.1（规范卷/`arena_rt`）+ §8 `P38-Q13`**：明文规定 `next/04 §4.2` 全部只读入口①–④、单元素写入口第 1～4 类、第 6 类写检查点（`set`）及 `@safe` 直访一律按字节区间反向求交 `active_slice_muts`（默认轨返 `ArenaError.Borrowed`，`@safe` 报 `RUNTIME_BORROW_VIOLATION`）；同时明文规定一等 `mut []T` 自身元素写免逐元素检查点；在 `E46` 补齐 `m` + `s.get()?` / `s.at(0).set(5)?` / `@safe s[i] = v` 三条反例 | 已闭环 |
| **C-m1** | Minor | 规则 3 #4“仍允许或按 §3.3-M1 递进 `seq`”条文二义，且 `MutBorrowed` 与 `FrozenByView` 对整体重赋值口径不一 | **§3.3 规则 3 #4**：统一为 `Alive` / `FrozenByView` / `MutBorrowed` 三态均允许对 `var`/`mut` 独占视图整体重赋头，统一递进 `seq++` 使旧 `loan:x@old` 失效（旧借出值仍经存储 `Origin` 与父 `Loan` 锁旧宿主） | 已闭环 |
| **C-m2** | Minor | `reborrowParams` 缺数据结构，未定义无 `FlowImpl` 被调（函数值 / `dyn` / 抽象 trait）的保守规则 | **§3.3 规则 3 #12 + §7.1**：写明 `reborrowParams` 与现行 `FlowImpl` 同构为 `ret: Set<形参>`、`dests: Map<出参, Set<形参>>`（独占/共享由目标类型是否 `IsExclusiveView` 决定，元组返回按分量整体取并集）；明文规定无 `FlowImpl` 被调返回值保守重借全部视图形参 | 已闭环 |
| **C-m3** | Minor | `arena(mut) []T.get_mut()?` 取 `Origin = {m}` 会令 `g(h, cur)` 误把 `cur` 判为 `MutBorrowed` | **§3.3 规则 0 第 1/2 条 + 规则 2 第 3 条 + §7.1**：为 arena 局部根设立独立存储令牌 `arena_local:m@seq`，仅参与 `E0328` 逃逸判定，排除在绑定锁判定 `target ∈ Origin(y)` 之外 | 已闭环 |
| **C-m4** | Minor | `docs/ledger/compiler.md` `D370` 详情卡断链 `next/01_generics_and_traits.md` | [`docs/ledger/compiler.md`](../../../ledger/compiler.md#d370) `D370` 归属行已修正为 `../design/specs/next/01_traits_and_generics.md`（未改动状态轨迹） | 已闭环 |
| **C-m5** | Minor | §8 “建议”列把尚未完成的复核结论提前写入正文 | **§8 卷首注记与“作者推荐”列**：全部改回作者推荐口径，标明独立评审/复核最终立场以附录 A / 附录 C 为准 | 已闭环 |

---

## 附录 E：v2.1 八项确认与签发结论（claude-acceptance，2026-12-04）

> **范围**：按[附录 C](#附录-cv2-定点复核报告claude-acceptance2026-12-04) §C.7 与交接单，只核 C-B1、C-M1、C-M2、C-m1～C-m5 这 8 条，以及它们改动到的正文位置，不做全量复核。基线是 `develop` @ `50757e0e`，对照 v2 提交 `141691fa`。
>
> **结论：7 项已闭环；C-m3 的修法新带出 1 项 Major（E-M1）。** E-M1 是一处局部文本修订，不改任何 `Qx` 选项；改完后复核线只需核这 1 条，即可签发“通过，可交用户集中拍板 `P38-Q1`～`Q16`”。

### E.1 八项逐条确认

| 编号 | 正文位置（`50757e0e` 行号） | 核对要点 | 结论 |
| :--- | :--- | :--- | :-: |
| **C-B1** | 规则 0 第 2 条（L133–L136）、规则 3 #5（L181）、表后注记（L194–L198） | ① 两类锁（`MutBorrowed` / `FrozenByView`）的 `E0202` 清单都加入了“转移”；② #5 前提①要求被转移的 `t` 处于 `Alive`，转移视同对 `t` 的 `own` 消费，`val tv: []T = t; cur = t` 报 `E0202`；③ 原“无其他存活绑定持 `loan:x@old`”前提已删除，改为明文豁免“同次拆分兄弟及其后代持 `loan:x@old`”；④ 注记改成三步借链归纳：兄弟 `h` 与 `t` 按 `I-Disjoint` 不相交，`t` 自身 `Alive`，所以新 `cur` 与存活兄弟仍不相交。正文、表格、注记三处口径一致 | ✅ |
| **C-M1** | 规则 0 第 2 条“统一冲突原则”（L137–L139）、规则 3 #6 / #7 / #9（L182 / L183 / L185） | 冲突当且仅当满足三者之一：同一根绑定；一方 `Loan` 含另一方当前的 `loan:`；无绑定临时视图的存储 `Origin` 重叠。共同祖先（同含 `loan:m`、同为 `Origin = {v}`）不冲突，`merge(l, r)`、`g(rl, r)`、`g(h, cur)`、`return (h, t)` 均放行；#6 / #7 / #9 三行都改为引用这一原则，与规则 4 / `I-Disjoint` 不再矛盾。`g(m, m)`、`g(v.as_mut_slice(), r)`（`r` 来自 `v`）仍被拦下 | ✅ |
| **C-M2** | 规则 2 第 3 条（L156–L160）、§6 #17（L339）、§7.1 规范卷 / `arena_rt` 行（L349、L353）、§8 `P38-Q13` | 已有正向登记（先查重叠，再登记；绑定销毁时反登记并递减 `KR`）。反向检查覆盖 next/04 §4.2 全部只读入口①–④、单元素写入口第 1～4 类、第 6 类写检查点（`set`）和 `@safe` 直访：都按字节区间与 `active_slice_muts` 求交，默认轨返回 `ArenaError.Borrowed`，`@safe` 报 `RUNTIME_BORROW_VIOLATION`。经一等 `mut []T` 自身写可以免逐元素检查点。§6 #17 与 `E46` 已补 `s.get()?` / `s.at(0).set(5)?` / `@safe s[0] = 1` 三条反例。附录 C 指出的并发 `get()`、单对象写、`@safe` 三个缺口都已覆盖 | ✅ |
| **C-m1** | 规则 3 #4（L180） | 在 `Alive` / `FrozenByView` / `MutBorrowed` 三种状态下都允许整体重赋头，并 `seq++` 使旧 `loan:x@old` 失效；旧借出值仍经存储 `Origin` 与父 `Loan` 锁住旧宿主。原来的二义措辞（“仍允许或……递进”）全文检索 0 处 | ✅ |
| **C-m2** | 规则 3 #12（L188）、§7.1 检查器行（L352） | `reborrowParams` 与现行 `FlowImpl` 同构：`ret: Set<形参>`、`dests: Map<出参, Set<形参>>`；独占还是共享按目标类型是否 `IsExclusiveView` 决定；元组按分量取并。函数值、`dyn` 方法、trait 抽象调用等没有 `FlowImpl` 的被调，保守重借全部视图形参 | ✅ |
| **C-m3** | 规则 0 第 1 / 2 条（L128–L136）、规则 2 第 3 条（L158）、§7.1（L352） | 原问题已解决：`arena_local:m@seq` 已从 `target ∈ Origin(y)` 锁判定中排除，`g(h, cur)` 不再误拒。**但 L130 / L158 写成“仅参与 `E0328` 逃逸检查”，同时丢掉了现行的块寿命判定，见 E.2 E-M1** | ⚠️ 原问题闭环，新带出 E-M1 |
| **C-m4** | `docs/ledger/compiler.md` `D370` 归属行 | 链接已改为 `next/01_traits_and_generics.md`，目标文件存在；`50757e0e` 对台账只改了这 1 行，状态轨迹未动 | ✅ |
| **C-m5** | §8 卷首注记与表头（L379、L381） | 列名改回“作者推荐”，注明评审 / 复核的最终立场以附录 A / C 为准；“评审同意”“评审建议”字样全文检索 0 处 | ✅ |

**附带核对**：
- 附录 A / B / C 与 `141691fa` 逐字一致。
- v2 的旧矛盾措辞（`∪ Origin(x) ∪ Loan(x)` 预约、`Origin = {m}`、“须保证无除……”等）在正文中检索均为 0 处。
- `50757e0e` 只改了提案、提案索引、台账 1 行、`todo.md`、交接单与作者日志，没有改现行规范卷、真值源、生成物、编译器或语料。

### E.2 残余项

**E-M1（Major）：`arena_local:m@seq` 被限定为“仅参与 `E0328`”，丢掉了现行块寿命判定（`E0203` / `E0207`）。**

- **条文**：
  - L130 写“该令牌**仅参与 `E0328` 逃逸检查**”，L158 写“仅受 `E0328` 防逃逸约束”。
  - `E0328` 只管逃出**函数**。
  - 规则 0 第 1 条（L129）把块级逃逸 `E0207` 定义为 `Origin(v) ∩ Locals(B) ≠ ∅`，把跨赋值寿命判定交给 `E0203`。新令牌不是绑定名 `m`，又明确只参与 `E0328`，所以它既不落入 `Locals(B)`，也不参与 `E0203`。
- **与现行规范的冲突**：
  - 按 core/03 L91 和 next/04 L350，arena 借用绑定“是自己的来源根，`Origin = {b}`（局部令牌）”，读者计数“只覆盖 `b` 的存活区间”。
  - 现行语料 `E0203-N47` / `N48` / `N49`（D304 / Q1=A）正靠这一点拦截“内层块的 `get_mut()?` / `get_opt()` 守卫赋给外层更长寿的 `var`”。
  - 实测：`50757e0e` 基线上 `node compiler/src/jenny.ts check` 对这三例都报 `E0203`，退出码 1。
- **反例**（按 v2.1 条文放行，`text` 示意）：
  ```text
  fn bad(s: arena(mut) []i64, other: mut []i64) -> i64 ! ArenaError {
    var out: mut []i64 = other
    if true {
      val m: mut []i64 = s.get_mut()?   // 登记 active_slice_muts，持 KR
      out = m                           // 规则 3 #4：Origin(out) := {arena_local:m@1}；E0203 不看该令牌 → 放行
    }                                   // m 销毁：反登记 active_slice_muts、递减 KR；loan:m 随之失效
    val r: []i64 = s.get()?             // 反向检查已查不到 out 的区间 → 成功
    out[0] = 1                          // 独占写与存活只读借用 r 并存；KR 已不覆盖 out
    return r[0]
  }
  ```
  运行期登记的生命周期跟随 `m`，静态上 `out` 却比 `m` 活得长，C-M2 的全入口反向检查因此落空。若块内还有 `arena_drop`，`KR` 归零后 `out` 写入的就是已释放块。
- **来源**：这句措辞照抄了附录 C 的 C-m3 建议（“只参与 `E0328` 逃逸判定，不参与对绑定 `m` 的锁判定”）。复核方当时只想把它排除在锁判定之外，没写明块寿命判定要保留，这一缺口由复核方的建议措辞引入。
- **修法**（局部文本，不改 `Qx`）：
  1. L130 改为：“该令牌**不参与对绑定 `m` 的锁判定**（`target ∈ Origin(y)` 排除 `arena_local:*`），但**照常作为 `m` 所在块的局部令牌**参与 `E0207`（`arena_local:m@* ∈ Locals(B_m)`）与 `E0203` 寿命判定；逃出函数报 `E0328`”。
  2. L158 的“仅受 `E0328` 防逃逸约束”改为“受 `E0203` / `E0207` 块寿命与 `E0328` 防逃逸约束”。
  3. §6 补一行正反例：上例 `out = m` 报 `E0203`；`E0203-N47` / `N48` / `N49` 保持现行期望，只把 `m` 的类型标注改成 `mut []i64`。
- **核对修法与 C-m3 原问题不冲突**：
  - `g(h, cur)` 只涉及锁判定，修法不改锁判定，仍然放行。
  - 规则 3 #5 转移 `cur = t`（`t` 来自同块的 `m`）时，若 `cur` 声明在 `m` 的块外，按修法报 `E0203`，与现行 N47 口径一致；同块内转移照常放行。

### E.3 给 `P38-1` 的非阻断实施提示

1. 转移、重赋后，`Origin` 里可能留着旧代际的 `arena_local:m@old`。`E0328` 要按令牌**种类**（`arena_local:*`）判定，不能按 `seq` 精确匹配；`E0207` / `E0203` 按绑定 `m` 的块判定，不看 `seq`。
2. 反向检查要覆盖 next/04 §4.2 **落地时**的全部入口。请在 `P38-1` 计划里按 next/04 现行条文逐项列出 `for x in s`、`get_opt`、`*s`、`(*p).m(...)` 等入口，并各配一条运行期反例，不要只引用“①–④”这几个编号。
3. 跑现行语料 `E0203-N47` / `N48` / `N49` 和 `E0325-P3` 作回归锚点：前三例必须仍报 `E0203`；第四例的 `val m: []i64 = sm.get_mut()?` 在 P-38 下改为 `mut []i64` 或改走 `get()?`，具体由 `P38-1` 按 `Q13` 处理。

### E.4 签发结论

- **当前**：暂不签发“通过”。8 项中 7 项已闭环；C-m3 已闭环，但新带出 **E-M1（Major）** 一项残余。
- **下一步**：作者按 E.2 修法出 `v2.2`（只改 L130 / L158 两处措辞，§6 补 1 行），复核线只核 E-M1 一条，即可签发“通过，可交用户集中拍板 `P38-Q1`～`Q16`”。
- **另一条路径**：E-M1 不涉及任何 `Qx` 的选项与推荐，用户也可以现在就按推荐项集中拍板 `P38-Q1`～`Q16`，把“E-M1 修订并确认”列为 `P38-1` 的开工前提。

---

## 附录 F：v2.2 E-M1 修补对账与用户拍板结论（2026-12-04）

> **说明**：2026-12-04 用户按附录 E.4 路径二对 **`P38-Q1`～`Q16` 全部按推荐选项 `A` 整案拍板**，并同步要求按附录 E.2 修补唯一残余项 `E-M1` 出 `v2.2`，以“复核线确认 `E-M1`（`T-20261204-p38-v2-2-confirm`）”作为 `P38-1` 开工前提。附录 A～E 原文完整保留一字未改。

### F.1 `v2.2` 局部修订对账（仅 `E-M1` 一项）

| 编号 | 级别 | 附录 E 发现摘要 | `v2.2` 修订位置与落盘内容 | 状态 |
| :--- | :-: | :--- | :--- | :-: |
| **E-M1** | Major | `arena_local:m@seq` 被写成“仅参与 `E0328`”，丢失现行块寿命 `E0203` / `E0207` 判定（内层 `val m = s.get_mut()?; out = m` 逃出块后 `m` 反登记 `active_slice_muts` 与 `KR`） | ① **§3.3 规则 0 第 1 条**：明文规定 `arena_local:m@seq` 仅排除在绑定锁判定 `target ∈ Origin(y)` 之外，**照常作为 `m` 所在块的局部令牌**参与 `E0207`（`∈ Locals(B_m)`，按 `m` 的块判定、不看 `seq`）与 `E0203` 块寿命判定，逃出函数按 `arena_local:*` 种类报 `E0328`；② **§3.3 规则 2 第 3 条**：改为“受 `E0203` / `E0207` 块寿命与 `E0328` 防逃逸约束”；③ **§6 #18**：补入内层 `out = m` 报 `E0203` 与 `E0203-N47`～`N49` 回归锚点行 | 已闭环 |

### F.2 用户拍板结论汇总（2026-12-04，16/16 全部选 A）

| 编号 | 拍板结论 | 核心定案内容 |
| :--- | :-: | :--- |
| **`P38-Q1`** | **选 A** | 可变切片采用 **`mut []T`**（可空 `mut []? T`，`FnTypeParam` LL(3)，禁 `new mut []T`，类型键带 `mutable` 位） |
| **`P38-Q2`** | **确认 A** | 彻底废除 `[]T` 权限跟随与 `!ro`，任何 `[]T` 恒只读，按铁律 3 同批切换全仓、零过渡期 |
| **`P38-Q3`** | **选 A** | 统一调用点 `mut` 原则（调用点 `mut` ⇔ `ParamMode mut` 或从非独占位置隐式擦除 `mut dyn`）；已有 `mut []T` 与已擦除 `mut dyn` 传参不写 `mut`，预约由 `IsExclusiveView(paramTy)` 共同触发 |
| **`P38-Q4`** | **选 A** | 首版仅放行元组（支撑 `split_at_mut`），禁 `IsExclusiveView` 入 `struct`/`enum`/`[N]T` 字段（`E0203`）；复合类型传染 `IsExclusiveView`、复制即独占重借 |
| **`P38-Q5`** | **选 A** | 全部区间下标 `m[i..j]` 一律只读返回 `[]T`；首版仅提供显式 `m.slice_mut(start, len)` |
| **`P38-Q6`** | **选 A** | `impl Ext for []T` 仅限只读 `self` 方法回退到 `mut []T`（`mut self` 绝不回退） |
| **`P38-Q7`** | **选 A** | 允许可空单向降级 `mut []? T ⪯ []? T` |
| **`P38-Q8`** | **选 A** | 抢在 `S2.8-Z`、`Spec-Clean`、`std` Wave 1A 之前落地 `P-38`（与 `D352`～`D362` 并行；若清障先完成则延期 `D367`/`D369`/`D370` 至 `P38-1` 结构性关闭，不打临时补丁） |
| **`P38-Q9`** | **选 A** | 采纳存储 `Origin`（含 `arena_local:m@seq`）+ 借链令牌 `loan:x@seq` 双轨模型、统一祖先冲突原则与 16 类流向表，同批修 `core/03 §3.1` 第 2 条 `mut dyn` 转发关闭 `D369` |
| **`P38-Q10`** | **选 A** | 首版禁止 `IsExclusiveView` 作任何泛型类型实参（隐式 `¬IsExclusiveView` → `E0515`），同批适用 `mut dyn` 关闭 `D370`；`fn(mut []T)` 不受限 |
| **`P38-Q11`** | **选 A** | 独占视图默认独占重借 + 借链后代回写转移 `cur = t`（被转移绑定 `t` 须 `Alive` 并置 `Moved`，明文豁免兄弟持 `loan:cur@old` 的 `MutBorrowed`） |
| **`P38-Q12`** | **选 A** | 撤销 S4a 对独占视图分量的只读化；写元素随类型，重绑头才需 `var` |
| **`P38-Q13`** | **选 A** | `JnArenaHeader` 对称增补 `slice_mut_count` + `active_slice_muts` 且 `next/04 §4.2` 全部读写入口与 `@safe` 直访均反向求交，`arena(mut) []T.get_mut()` 返回一等 `mut []T` 并退役该路径 `E0325` |
| **`P38-Q14`** | **选 A** | 首版维持词法块级锁（`core/02` 附录 A），改进 `E0106`/`E0202` 内层块提示，`P38-1` 强制统计语料迁移中被逼加内层块的精确处数 |
| **`P38-Q15`** | **选 A** | `own` 作用于 `mut []T` 沿用 `D114`：`W0203` 空操作，按调用期独占重借传参 |
| **`P38-Q16`** | **选 A** | 采纳 `jrt` 独占借用标签栈与新故障码 `EXCLUSIVE_VIOLATION`（登记 `next/08`，随 `P38-2` 交付并接入 `E46` 与 `fuzz`） |

### F.3 `P38-1` 开工前置与附录 E.3 必带实施项

1. **硬开工前提**：独立复核单 [`T-20261204-p38-v2-2-confirm`](../../../handoff/T-20261204-p38-v2-2-confirm.md) 确认 `E-M1` 1 条闭环签发后，即可直接启动 `P38-1`；
2. **起草 `P38-1` 交接单必带附录 E.3 三项提示**：
   - `E0328` 按令牌种类 `arena_local:*` 判定（不按 `seq`），`E0207`/`E0203` 按绑定 `m` 的块判定（不看 `seq`）；
   - 按 `next/04 §4.2` 现行条文逐项枚举 `for x in s`、`get_opt`、`*s`、`(*p).m(...)` 等全部入口并各配 1 条运行期反例进 `E46`；
   - 以 `E0203-N47` / `N48` / `N49`（须继续报 `E0203`）与 `E0325-P3`（按 `Q13=A` 切换）作为必过回归锚点。

---

## 附录 G：v2.2 E-M1 最终确认与开工签发（claude-acceptance，2026-12-04）

> **范围**：按交接单只核 E-M1 一条，以及附录 A～E 是否被改动、附录 E.3 是否转抄进附录 F.3。基线是 `develop` @ `2b063b1c`，对照 v2.1 确认提交 `891db6f8`。
>
> **结论：E-M1 已闭环，签发通过，`P38-1` 开工前提已满足。**

| 核对项 | 落点 | 结果 |
| :--- | :--- | :-: |
| 规则 0 第 1 条 | L130：`arena_local:m@seq` 只排除在 `target ∈ Origin(y)` 锁判定之外；照常作为 `m` 所在块的局部令牌参与 `E0207`（`∈ Locals(B_m)`，不看 `seq`）与 `E0203`；逃出函数按 `arena_local:*` 种类报 `E0328`。附录 E.2 修法 1 已原样落盘 | ✅ |
| 规则 2 第 3 条 | L158：改为“受 `E0203` / `E0207` 块寿命与 `E0328` 防逃逸约束” | ✅ |
| §6 #18 | 内层块 `out = m` 报 `E0203`；以 `E0203-N47`～`N49` 为回归锚点 | ✅ |
| 旧措辞清理 | 正文检索“仅参与 `E0328`”“仅受 `E0328`”均为 0 处 | ✅ |
| 与 C-m3 不冲突 | 锁判定仍排除 `arena_local:*`，`g(h, cur)` 照常放行 | ✅ |
| 附录 A～E 原文 | 与 `891db6f8` 逐字一致（只在附录 E 后新增分隔线和附录 F） | ✅ |
| 附录 E.3 → F.3 | 三条实施提示都已转抄进 F.3 第 2 项 | ✅ |
| 改动范围 | `2b063b1c` 只改了提案、提案 README、`todo.md`、本交接单与作者日志，没有改现行规范卷、台账、编译器或语料 | ✅ |

**实测**：在 `2b063b1c` 上，`node compiler/src/jenny.ts check` 对 `E0203-N47` / `N48` / `N49` 都报 `E0203`，退出码 1。它们可以作为 `P38-1` 的回归锚点。

**给 `P38-1` 的一处措辞更正（非阻断，不影响签发）**：附录 E.2 修法 3 和 §6 #18 都写了“`N47`～`N49` 仅将 `m` 类型标注改为 `mut []i64`”，这是复核方原措辞带进来的笔误。准确的范围是：
- 只有 `N47` / `N48` 用了 `get_mut()?` 并写了 `val m: []i64` 标注，需要改成 `mut []i64`。
- `N49` 是只读 `arena []i64` 的 `get_opt()` 模式绑定，没有类型标注，**保持原样**。它照样报 `E0203`，因为规则 0 第 1 条对 `get()` 路径同样使用 `arena_local` 令牌。

请 `P38-1` 起草交接单时按上述范围执行。
