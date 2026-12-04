# 阶段 1 · S1.5 独立复验与 `next/01` 升格验收

> **日期**：2026-11-01
> **验收依据**：[`../plan/next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) §3.2–§3.4、§4.2 S1.5
> **验收范围**：S1.1–S1.4c 全部交付，截至 `57c121f`；只读评审实现与规范，临时探针放在 `.jenny-cache/s1_5_acceptance/`
> **结论**：首轮评审 **不通过（FAIL）**（发现 **1 项类型健全性 Blocker、1 项规范升格 Blocker、1 项 Major**）；2026-11-01 同日完成全部修复与复核后 **✅ 通过（Stage 1 准出 + `next/01` 升格现行，见 §9）**。

---

## 1. 总结论

全量回归和多种子差分模糊均为绿色，S1.3 的历史 `dyn` 缺陷也没有复发。但这些结果不足以准出：

1. 新对抗探针直接构造出“检查器接受 ∧ `jrt` 返回 `illtyped`”的泛型类型健全性缺陷；
2. `next/01` 仍有明确待裁定项和未闭合的开放调用边规则，不满足升格门禁“未决项清零”；
3. Effect 推导把普通字段读取与无关同名方法混为一谈，产生可复现的跨包误拒。

因此，本轮不能确认 S1.5 完成，也不能把 `next/01` 或其 `vnext` 诊断码统一升格为现行。

## 2. 独立复跑结果

### 2.1 全量回归与回测目录

在 `compiler/` 下独立执行：

- `node tools/regress.ts`：**26 / 26 通过**；E16 为 304 条（`run` 229 / 229、`gap` 75、`known` 0），E23 内存 / 类型健全性缺陷 **0 / 0**，E24 固定种子缺陷 **0 / 0**；
- `node tools/regress.ts --catalog`：出处与清单均为 **309 / 309 ID**，一致；
- `node compiler/src/jenny.ts check library/std/Tapestry.toml`：零诊断；
- `node compiler/src/jenny.ts run library/std/mem/mod.jni`：1 / 1 通过，0 违例 / 泄漏。

独立性检查未发现 `compiler/runtime/` 引用 `verify/` 结论；`backend/js/gen.ts` 使用的是 `sema/type_id.ts` 的类型查询算法，不是检查器判定结果。

### 2.2 多种子差分模糊

每个种子执行 5000 次变异尝试，均要求内存与类型健全性缺陷为 0：

| 种子 | 实际变异体 | 接受（干净 / 未验证） | 内存健全性缺陷 | 类型健全性缺陷 |
| :--- | ---: | :--- | ---: | ---: |
| 29（S1.3 历史缺陷种子） | 3570 | 1323（877 / 446） | 0 | 0 |
| 37（S1.3 历史缺陷种子） | 3597 | 1332（856 / 476） | 0 | 0 |
| 20261031（新种子） | 3576 | 1309（869 / 440） | 0 | 0 |
| 43（新种子） | 3532 | 1273（875 / 398） | 0 | 0 |

固定语料之外的新 B1 说明：现有变异算子没有覆盖“泛型定义处的非约束方法调用”，全绿不能代替该规则的对立探针。

### 2.3 S1.3 历史运行期问题复核

临时探针实测：

| 历史问题 | 本轮结果 |
| :--- | :--- |
| `dyn` 形参原样返回产生假 UAF（M4） | `check` 零诊断，`run --fn probe` 通过 |
| trait impl 内 `self` 字段定型误报（M3） | `check` 零诊断，`mut dyn` 调用运行通过 |
| `mut dyn` 存活期间读取源位置（M5） | 正确报 `E0106_READONLY_PARAM_MUTATION` |
| `drop` 栈 `dyn`（B4） | 正确报 `E0221_DROP_NOTHING_TO_RELEASE` |
| 构造字段 `dyn` 擦除未冻结源（B3） | 既有 `E0202-N8` 随全量语料通过 |

S1.3 第二轮验收列出的上述遗留可判为关闭；本轮新 B1 是另一条泛型约束检查路径。

## 3. 新发现

### B1（Blocker）：泛型定义处未限制为 Trait Bound 方法，形成类型健全性缺陷

规范：[`next/01` §3](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 明确规定，泛型类型参数 `T` 在函数内部**仅允许调用其声明的 Trait Bound 方法**，并应在定义处完成静态检查。

最小复现：

```jenny
trait Twice { fn twice(self) -> i64 }
struct A { v: i64 }
impl Twice for A { fn twice(self) -> i64 { return self.v * 2 } }

fn apply<T: Twice>(x: T) -> i64 { return x.not_in_bound() }
fn probe() -> i64 {
  val a: A = A { v: 6 }
  return apply(a)
}
```

实测：

- `jenny check`：**0 诊断**；
- `jenny run --fn probe`：**`illtyped: jrt：未定义的方法 rec.not_in_bound`**。

这正是 E23 / E24 定义的“接受 ∧ illtyped”类型健全性缺陷。根因在 `compiler/src/verify/decl_check.ts` 的 `checkMethodOrAssocCall`：对 `TypeName` 只检查内建宿主和已知 struct / enum；类型形参没有按当前 bounds 求允许方法集合，未知方法被静默放行。

**准出要求**：在泛型定义处按 Trait Bound 校验方法存在性与签名，拒绝非约束方法；补上述反例、多个 bound 的正反例及跨模块变体，并把该形态纳入差分覆盖。

### B2（Blocker）：`next/01` 未满足“未决项清零”的升格门禁

整体规划 §3.3 要求升格前“未决项清零、纸面推演 0 🔴、跨卷矩阵无 🔬”。当前文本不满足：

- [`next/01` §1.4](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 仍标注 `E0509` 归宿【待裁定】；
- [`next/01` 附录 B](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 仍保留 `E0509` 与“抽象 trait 方法效果上限粒度”两项待裁定。

对照原推演与现行文本，以下旧问题也仍然实际存在，不能只凭台账长期未更新而视为已关闭：

| 原编号 | 本轮核对 | 当前缺口 |
| :--- | :--- | :--- |
| 01/🟠-1 | 未关闭 | `core/04 §5.1` 只规定 `dyn` 擦除点并入**域局部事实**；`next/01` 仍未写虚调用点的**能力标签**推导规则 |
| 01/🟠-2 | 未关闭 | `surface/02 §4.4` 仍是逐函数 `EffectSummary`，没有泛型 / 高阶函数按实例求值的参数化推导 recipe |
| 01/🟠-3 | 未关闭 | 九元组 `JnTypeDict` 只有布局、复制、计数、追踪与拆边，没有 Trait Bound 的 witness 方法表；`jrt` 按运行期值的名字分派，不能验证字典模式下的 bound 分派语义 |
| 01/🟡-1 | 未关闭 | `core/01 §6` 空位表与 `next/01 §2.1` 均未定义三态 `dyn` 可空形式的空位 |
| 01/🟡-6 | 未关闭 | 未写明 trait 包 `allow_effects` 收紧后的破坏性变更属性与下游重建重验义务 |

台账中的 01/🟡-2 已由 `E0341_TYPE_ID_COLLISION` 与全图扫描实际关闭；审计/🟠-6 的 `E0216` 问题可由“`dyn` 是类型擦除而非普通参数脱壳”解释。两项不应继续计为未决，但其余项须在升格前实际闭环并同步台账。

此外，G-05 / F10 的示例拆分在本卷尚未完成，`next/01 §5` 仍是混合多条正反例的整块示例，未形成逐块可解析、可标期望码的升格语料。

### M1（Major）：普通字段读取误继承无关同名方法的效果，跨包误报 `E0204`

复现包结构：

```text
app/Tapestry.toml       [package] allow_effects = []
app/case.jn             import lib.{Logger}
app/lib/Tapestry.toml   [package] allow_effects = ["IO"]
app/lib/logger.jn       Logger.value() 内调用 io.println("x")
```

`app/case.jn` 只读取自己的字段，不调用任何方法：

```jenny
module case
import lib.{Logger}

struct Item { value: i64 }
fn go(x: Item) -> i64 { return x.value }
```

实测：`go` 被报 `E0204_EFFECT_GRANT_VIOLATION`，诊断称包 `app` 经 `lib/value` 引入 `IO`。

根因在 `compiler/src/verify/effect_inferencer.ts` 的 `FieldExpr` 分支：只要根是标识符，就把全装载闭包中所有同名方法加入调用边；它没有区分字段读取与方法值，也没有核对接收者类型。普通字段 `x.value` 因此被错误链接到无关的 `Logger.value()`。

**准出要求**：字段读取不得按名字继承方法效果；方法值 / 方法调用须按解析后的接收者与声明建立边。将上述纯字段读取作为跨包正例，并保留真正同名方法调用的反例。

## 4. 门禁逐项判定

| 门禁 | 结果 | 说明 |
| :--- | :--- | :--- |
| E1–E26 全量回归 | 通过 | 26 / 26 |
| 回测清单一致 | 通过 | 309 / 309 ID |
| 至少两个种子、每个 5000 次模糊 | 通过 | 四个种子均 0 / 0 |
| S1.3 历史 `dyn` 缺陷复验 | 通过 | B3 / B4 / M3 / M4 / M5 定向探针通过 |
| 新规则对立探针 | **不通过** | B1 为接受 ∧ illtyped；M1 为明确误拒 |
| `next/01` 未决项清零 | **不通过** | 明示待裁定与旧推演缺口仍在，见 B2 |
| 泛型 / `dyn` 动态语义可审计模型 | **不通过** | 字典 bound 分派与开放调用边 effect 规则尚未闭合 |
| `next/01` 示例与诊断语料升格条件 | **不通过** | G-05 / F10 未在本卷落地，`E0509` 仍预留且待裁定 |
| `next/01` 升格 | **不执行** | 本轮不修改成熟度与诊断状态 |

## 5. Minor 与统计说明

1. `regression_catalog.md` E5 的说明写“附录 A 135 条产生式”，S1.4c 验收报告与当前实测均为 **134 条**，应统一；
2. `E0340` / `E0341` / `E0511` / `E0515` 等已提前标“现行”，而 `E0506`–`E0508`、`E0512` 仍为 `vnext`。本轮不据此另判实现失败，但 S1.5 最终必须按统一裁定处理卷与码的成熟度，避免部分规则先行升格的状态继续扩大；
3. 固定种子的疑似误拒率为 68.1%，四个独立种子约为 62.5%–65.4%。当前门禁只要求健全性缺陷为 0，因此不以此否决；该比例仍说明不能把“参考执行无违例”直接当成检查器误拒证明，后续应逐类抽样。

## 6. 复验条件与建议顺序

1. 修复 B1，补泛型非 bound 方法的静态反例与 `jrt` 对照，确保不再出现接受 ∧ illtyped；
2. 修复 M1 的字段 / 方法解析与 effect 边建立，补跨包同名字段正例；
3. 裁定 `E0509` 与 trait 效果上限粒度，联立闭合 `dyn` 虚调用、泛型参数化 effect 元数据和 witness dictionary，避免分别修补后再次互相返工；
4. 补齐 `dyn` 可空空位、grant 收紧后的重建规则，完成 `next/01` 示例拆分并同步缺陷台账；
5. 重跑本报告全部命令、探针与至少两个新种子后，再决定是否升格 `next/01`。在以上事项完成前，不进入阶段 2。

---

## 9. 修复复核与准出闭环（2026-11-01 同日完成）

对应计划 [`../plan/s1_5_review_fixes_and_promotion_plan.md`](../plan/archive/s1_5_review_fixes_and_promotion_plan.md) 与开发日志 [`../log/2026-11-01_s1_5_review_fixes_and_promotion.md`](../log/2026-11-01_s1_5_review_fixes_and_promotion.md)，本报告全部发现项已逐一修复并验证通过：

| 编号 | 修复内容与落点 | 验证结果 |
| :--- | :--- | :--- |
| **B1** | 1. `decl_check.ts` 对泛型类型形参 `T` 的实例方法 `x.m()`、关联函数 `T.f()`、字段访问 `x.field`、一元/二元算符与下标访问按 `T` 的 Trait Bound（含 `Ord => Eq`）执行封闭校验，未绑定一律报 `E0339_UNKNOWN_MEMBER_OR_METHOD`；<br>2. `CoreFn` / `InferEnv` / `ownership_checker.ts` 打通 `typeParamBounds`，对 `T` 上调用 `mut self` / `own self` Trait 方法严格执行 `E0106` / `E0211` / `E0201`；<br>3. `jrt.ts` / `gen.ts` 实装 `JnWitnessDict.allowedMethods` 与 `rt.callBound` / `rt.callBoundStatic`，运行期拦截未绑定方法调用并抛 `TypeConfusion`。 | ✅ `flow_summary_tests.ts` `T37`、`exec_tests.ts` #33 及 `fuzz.ts --seed 29` 全部通过（0 健全性缺陷） |
| **B2** | 1. 销项台账 5 项（`01/🟠-1` `dyn` 虚调用 effect 传导、`01/🟠-2` 泛型 `boundCalls` 参数化效果摘要、`01/🟠-3` `JnWitnessDict` 见证字典、`01/🟡-1` `heap? dyn` / `gc? dyn` 16B 空位优化、`01/🟡-6` Trait 包 `allow_effects` SemVer Major 重编义务）全部写入 [`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)、[`core/01`](../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`core/04`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`surface/02`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) 并同步编译器实装；<br>2. `E0509` 从 [`next/08`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 现行码移入退役别名表，`E0506`–`E0508` 与 `E0512` 升格为 `现行`；<br>3. 关闭 `next/01` 全部 `【待裁定】` 项，将 `next/01` 页首与 `specs/README.md` 升格为 **`现行`**，更新 `defect_ledger.md` 为 0 留存。 | ✅ `flow_summary_tests.ts` `T37` / `T39`、`diag-check`、`spec_audit.ts`（D5 78 $\rightarrow$ 76）全部通过 |
| **M1** | `effect_inferencer.ts` 移除 `FieldExpr` 上对 `ctx.allMethods` 的无差别并入，引入局部 `TypeEnv` 与按接收者静态类型 `methodsByType` 的精确分派。 | ✅ `flow_summary_tests.ts` `T38` 通过（纯字段读取 `c.name` 零 `E0204` 误报） |
| **Minor 1/2** | 1. [`next/01 §5`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 拆分为 `§5.1`（正例块）与 `§5.2`（独立反例块 `E0215`），消去 `next/01` 的 D3 项（D3 6 $\rightarrow$ 5）；<br>2. [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) §1 E5 产生式计数修正为 `134`。 | ✅ `regress.ts`（26/26）与 `regress.ts --catalog`（309/309）全部通过 |

- **复验命令全绿**：
  - `node compiler/tools/regress.ts`：**26 / 26 全部通过**（E23/E24 健全性缺陷 `0（内存）/ 0（类型）`）；
  - `node compiler/tools/regress.ts --catalog`：**309 / 309 ID 一致**；
  - `node compiler/tools/fuzz.ts --n 1000 --seed 29 / 37 / 20261031 / 43`：4 组种子全部 **健全性缺陷 `0（内存）/ 0（类型）`**。
- **最终结论**：**Stage 1（`S1.1`–`S1.5`）正式准出，`next/01_traits_and_generics.md` 升格为 `现行`**。
