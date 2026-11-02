# 开发日志：S2.1b 检查器默认拒绝（2026-11-02）

依据：[S2.1b 计划](../plan/s2_1b_checker_fail_closed_plan.md)、[P-21 提案](../design/specs/proposal/checker_fail_closed_soundness_proposal.md)、S2.1 复验报告 §8（7 Blocker）。目标：把“检查器接受”的含义从“没发现问题”改成“证明过”。

## b-0 基线收尾

- **R1**：`jrt_tests.ts` 向 `allocStack(nv: Value, …)` 传裸 `"x"`（`Value` 是判别联合、不含裸 `string`）→ 改 `rt.literal("x")` 产合法 `StrV`；`tsc` 复 0。
- **合入 develop**（`26c1cc2`）：6 处冲突——`MEMORY.md`（取 develop 的 S2.0/P-20 v3.1 行 + 保留我方 S2.1/S2.1b 行）、`docs/design/specs/README.md`、`docs/design/specs/next/00_syntax_and_control_flow.md`、`docs/design/specs/proposal/README.md`（同构：develop 行更新 + 我方新增行）、`jenny_grammar.spec.ts` 与 `index.gen.ts`（生成物取 develop 后 `grammar-sync` 重生成，不手改）。
- 合并后 `regress.ts` 26/26 复绿。

## b-1 矩阵工具与基线

新增 `tools/soundness_matrix.ts` + `tools/p21_impact.ts` + `src/verify/skip_audit.ts`。

### 跳过点计数（`--skips`；覆盖规范语料 364 + 35 号 74 + seed_10 10）

`skip(rule, category, site)` 单入口（`skip_audit.ts`），四类：已报错 / 门禁内 / 外部成员 / 能力缺口。已接线 decl_check 12 点（`assertCompat` 的 `catch` 与 `typeOf=null`、`compat` 的 null 与 `knownName`、E0339 三处、E0337 两处、E0315、赋值目标、E0511 impl 目标）与 ownership_checker 5 点（借用绑定两型、绑定注解 unknown、绑定类型 null、E0221 hasUnknown 豁免）。语料合计 **capability 150**（E0345 86、E0339 48、E0315 3、E0511 1、assign 1、compat/knownName 8、bind-type 3——ownership 侧在 checkerVerdict 路径外，另计）。

### 三矩阵基线（`--emit-known` → `soundness_matrix.known.json`）

| 矩阵 | 组合 | 接受 | 异常 | 漏报 | 误报 | 码不符 |
| --- | --- | --- | --- | --- | --- | --- |
| E27 视图逃逸 | 804 | 290 | 228 | 160 | 68 | — |
| E28 类型 | 209 | 45 | 45 | 45 | — | 0 |
| E29 规则 | 58 | 12 | 12 | 12 | — | 26 |

- **E27 漏报分布**：`loop_outer`/`outer_block` 两去向系统性失守（`o = <局部源>` 写入外层绑定后返回，Place 溯源不过赋值）；`if is` / `??` 包装 / 整体降级（`return a`）三类中转基本全漏；`var a = [3]u8{…}` **未标注**数组全形态失守（标注形态大半被拦）；`str` 切片全去向失守（str 视图不进 Origin）。jrt 侧 `accept_bad` 占多数 → 检查器漏报铁证。
- **E27 误报分布**：`param_view`/`str_lit` 经 `rebind`、臂内绑定、闭包捕获被拒（E0311 `val v = p` 即挂——视图类型进绑定推导失败）。
- **E28 漏报分布**：`!` / 局部闭包调用 / `??` / `catch` / 数组字面量五行 × 全位置，`typeOf` 返 null → Q4 静默；jrt `illtyped` 铁证占多数。
- **E29**：E0347 类型位 7 处全漏（形参 / 返回 / 字段 / 标注 / 泛型实参 / 构造头 / `new` 头 / impl 目标 / trait 约束中 7 项接受）；E0337 经 clo_call / `??` / `if` / `match` 漏 4；E0313 漏 clo_call。码不符 26 项跟踪：E0339 全形态由 E0311 先行兜底拒绝（fail-closed 成立、专属码未达），E0347-ret/ann 由 E0345 兜底。

### 启用前影响测量（`p21_impact.ts`；估算口径）

| 语料 | (a) 类型位未声明名 | (b) 非 isize 下标 |
| --- | --- | --- |
| 规范语料 364 | 70 处 / 54 单元 | 1 处 |
| 35 号 74 | 28 处 / 21 单元 | 1 处 |
| seed_10 10 | **0** | 0 |
| library/std 16 | **0** | 0 |

(a) 的语料数字全部是既有反例与书写性用例（限定路径 `Enum.Variant` 按首段解析后 seed/std 归零）——合法程序零误伤，可按预期开 E0347 类型位扩展；(b) 全语料仅 2 处+24 待定（调用结果等非标识下标），远低预期，可直接收 `isize`。

### 清单与门禁

- `regress.ts` 增 E27/E28/E29 三项 → **29/29 全绿**；`--catalog` 309/309 一致。
- 回测清单 §1 三行、§2 反查四处（core/03 §2 与 §3.1/§3.4/§3.5 挂 E27、core/01 §1.4 挂 E28、next/08 挂 E29、next/07 补 E27）。
- `known.json` 机制：名单内条目转好报“已修”并须删条目，新发现即非零退出——名单不漂移。

## 生成器摩擦记录（备忘）

1. `mut` 参数写法 `mut h: T`（前置），`h: mut T` 不解析——视图类型的 mut 去向两种均成立。
2. `catch` 的 fallback 收名字/括号/字面量，**不收裸记录构造**（`ev() catch S{x:1}` 解析 E0105）→ 用 `val fb = S{…}` 具名。
3. `(expr catch X).member` 全形态 E0105——`catch` 结果不可作成员宿主，矩阵成员形态绕行。
4. `struct S{f:str}`/`str` 字段、`BoxS` 与 `Bx` 双形：`struct_field`/`struct_method` 中转按 VT 分名。
5. `Vec<视图>` 不可表达（容器规则先行拦截）→ `vec_push` 去向全列记不可表达；`heap` 去向只收 static 来源（param_view+heap_field 期望=拒）。
6. 初版 `i64` 影响测量未计入 `Enum.Variant` 投影 → seed_10 虚报 23；限定路径改按首段解析后归零。

## 遗留

- `skip()` 尚未覆盖：E0313 非字面量分支、`checkConstruct` 的 opaque 头、ownership_checker 的 Origin 兜底、`sema/types.ts` `isView` null——随 b-2～b-4 改造时同步接线。
- `bind-type`/`borrow-*`/`E0221` 只在 ownership_checker 路径计数，`checkerVerdict` 经由 `checkModule` 不全覆盖——E28 门禁加 `--skips` 统计或独立驱动，随 b-5 定。
- E29 码不符 26 项（E0311/E0345 兜底）在 b-4 落地后应翻为命中；`known.json` 届时 `--emit-known` 重落。
