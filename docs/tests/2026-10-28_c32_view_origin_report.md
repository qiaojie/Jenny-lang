# C3.2 测试报告：视图来源与逃逸（E0203 / E0205 / E0207）

日期：2026-10-28。切片：M2 / C3.2（[计划](../plan/archive/m2_view_borrow_plan.md)，[日志](../log/2026-10-28_m2_view_borrow.md)）。

## 1. 范围

按 core/03 §2 令牌演算与 §3.1 / §3.3 / §3.3a / §3.4 / §3.5 的静态封锁：

- 来源令牌：`static`、`in:p`、`place:p`、`env`、`local:x@seq`（声明序）、`temp`（Temp_stmt）；
- 返回视图 `Origin ⊆ Legal(ret)`；`mut` 去向两档（只收 `In` / `Static` / `env`）；
- 语句级临时值不得越过语句；`new heap` / `Vec<视图>` / `heap<视图>` / 错误载荷禁视图；
- 栈闭包借用捕获逃逸 `E0205`，零捕获字面量构造点豁免（F5）；
- 调用点应用：直接调用用已分析 `FlowImpl`，前向引用 / `fn` 值被调退 `FlowContract`。

不在本片：E0202 冻结与借用区间（C3.3）、同根求值序（C3.4）、`FlowImpl` 产物化与 `W0202`（C3.5）。

## 2. 新增测试

`compiler/tests/sema/view_tests.ts` 20 条（并入 E9）：

| # | 断言 | 对应规范 / 语料 |
| :-: | :--- | :--- |
| T1 | `s.slice` 形参视图直通返回，零诊断 | A4-P1；selfIn 边 |
| T2 | `local.as_str()` 返回 → E0207 | A4-N1；`local:x` 令牌 |
| T3 | `own s` 形参 `.as_str()` 返回 → E0207 | A4-N2；own 落点非法 |
| T4 | 只读 `Vec<String>` 形参 `v[0].as_str()` 返回，零诊断 | core/03 §2 下标是位置 |
| T5 | 零捕获闭包直返，零诊断 | A6-P1；F5 豁免 |
| T6 | `new heap Header{...}` 视图驻堆 → E0203 | A6-N1；§3.1 |
| T7 | `keep(fn[mut n]...)` 返回 → E0205 | A6-N2；捕获经被调逃逸 |
| T8 | `f(x, make_temp().as_str())` 经 `fn` 值契约入绑定 → E0207 | A4-N3；§3.4 + 契约并集 |
| T9 | `pick(x, temp)` 直接调用按 FlowImpl 不传染，零诊断 | A4-P2；摘要直通 |
| T10 | `mut h` 去向写入 `Place(s)` → E0203 | §3.3a 规范例 bad |
| T11 | `mut h` 去向收 `In(s)`，零诊断 | §3.3a 规范例 set |
| T12 | 字面量视图返回，零诊断 | `static` 令牌 |
| T13 | 局部视图结构字段溯源返回 → E0207 | §2 视图边 → 绑定 Origin |
| T14 | 形参视图字段 `r.path` 返回，零诊断 | §2 `In(r)` |
| T15 | 形参内部缓冲 `r.body.as_str()` 返回，零诊断 | §2 `Place(r)` 合法落点 |
| T16 | `var v: Vec<str>` 注解 → E0203 | §1.3 视图元素容器禁令 |
| T17 | `fn[n]` 直返 → E0205 | §3.5 |
| T18 | `apply(fn[n]...)` 借用捕获作实参，零诊断 | §1.1 参数层只覆盖本次调用 |
| T19 | `raise E.Bad(s)` 视图载荷 → E0203 | §3.1 错误载荷去向 |
| T20 | 视图结构返回值含局部源 → E0207 | §3.3 并集检查 |

## 3. 语料转正（35 号）

| 用例 | 期望 | 实测 | 结果 |
| :--- | :-: | :-: | :-: |
| A4-P1 | - | - | ✅ run |
| A4-N1 | E0207 | E0207 | ✅ run |
| A4-N2 | E0207 | E0207 | ✅ run |
| A6-P1 | - | - | ✅ run |
| A6-N1 | E0203 | E0203 | ✅ run |
| A6-N2 | E0205 | E0205 | ✅ run |

附带命中（留 `gap` 至 C3.5 转正）：A4-N3 → E0207；A4-P2 已零诊断。

## 4. 全量验证

| 项 | 结果 |
| :--- | :--- |
| `tests/sema/run_tests.ts`（E9） | 50 + 20 + 20 通过 |
| `compiler/tools/k0_axiom_examples.ts`（E14） | run 17/17；gap 18（已命中 1，误报 0）；parse 36 |
| `compiler/tools/spec_corpus.ts --strict`（E16） | run 49/49；误报 0 |
| seed_10（E13） | 20/20 退出码 0，**视图规则零诊断命中**（无 E0203 / E0205 / E0207 误报） |
| `compiler/tools/regress.ts` | **16 / 16** |
| `checkModuleReport.unknownSites` | 视图片段沿用 Q4 口径计数，本切片测试未引入新增未知点位 |

## 5. 已知口径与边界

- **前向引用 / 递归**：未分析目标的直接调用按 `FlowContract` 保守并集（只可能误拒、方向安全）；C3.5 落地产物化与迭代收敛。
- **`Temp_stmt` 去向判定**：绑定 / 写入 / 返回报 `E0207`，经调用吸收进 `mut` 去向同样 `E0207`（§3.4）；`mut` 去向混入其余非法令牌报 `E0203`（§3.3a 混入点）。
- **`local:x@seq` 寿命比较**：以声明序近似 LIFO 析构序；借用绑定（`match` / `if is` / `for`）跳过 `temp` 检查（宿主临时值 Live 覆盖整个模式语句）。
- **闭包体内视图检查**：闭包体作内岛检查，`curFn / curImpl` 隔离——闭包体内 `return` 的视图规则本片不覆盖（归 C3.5 闭包 FlowImpl 或后续切片）。
- **`pipe`** 与 `new heap fn`（vNext）不参与视图溯源；`Vec.enumerate` 迭代器仍按未知类型跳过（Q4）。
