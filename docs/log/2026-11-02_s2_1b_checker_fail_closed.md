# 开发日志：S2.1b 检查器默认拒绝（2026-11-02）

依据：[S2.1b 计划](../plan/s2_1b_checker_fail_closed_plan.md)、[P-22 提案](../design/specs/proposal/checker_fail_closed_soundness_proposal.md)、S2.1 复验报告 §8（7 Blocker）。目标：把“检查器接受”的含义从“没发现问题”改成“证明过”。

## b-0 基线收尾

- **R1**：`jrt_tests.ts` 向 `allocStack(nv: Value, …)` 传裸 `"x"`（`Value` 是判别联合、不含裸 `string`）→ 改 `rt.literal("x")` 产合法 `StrV`；`tsc` 复 0。
- **合入 develop**（`26c1cc2`）：6 处冲突——`MEMORY.md`（取 develop 的 S2.0/P-20 v3.1 行 + 保留我方 S2.1/S2.1b 行）、`docs/design/specs/README.md`、`docs/design/specs/next/00_syntax_and_control_flow.md`、`docs/design/specs/proposal/README.md`（同构：develop 行更新 + 我方新增行）、`jenny_grammar.spec.ts` 与 `index.gen.ts`（生成物取 develop 后 `grammar-sync` 重生成，不手改）。
- 合并后 `regress.ts` 26/26 复绿。

## b-1 矩阵工具与基线

新增 `tools/soundness_matrix.ts` + `tools/p22_impact.ts` + `src/verify/skip_audit.ts`。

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

### 启用前影响测量（`p22_impact.ts`；估算口径）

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

---

# S2.1b-2：溯源完备（2026-11-02）

先行纸面：[`38_origin_totalization_dry_run`](../design/specs/tests/38_origin_totalization_dry_run.md)——六项改动对 A4/A5/A6 单调收紧，已算出的令牌不变，算不出的归宿从放行改 `{unknown}` 拒绝。

## 落地项

| 项 | 内容 | 文件 |
| :-: | :--- | :--- |
| N1 | `arrlit` Core 节点：`[a,b]` 与 `[n]T{fill/items}` 保型，`inferType` 返 `array<elem>`；checkExpr 元素按消费位、collectOrigin 元素并集 | core_ast / desugar / types / ownership |
| O1 | 出环 Origin 写回：`phiMoved` 汇合改为 `父栈 ∪ 体尾 ∪ break ∪ continue`——循环内对外层绑定的视图源吸收不再丢失（`return o` 恢复 E0207） | ownership.checkLoop |
| O2 | 臂作用域来源记忆：`checkBranch` 在臂栈存活时算 `viewOrigin(臂尾)` 存 `armOrg`；`checkReturn` 对 branch 值先 `checkExprOnce` 再溯源；fallthrough 臂补 `cond` 来源（`catch` 成功边） | ownership.checkBranch / checkReturn / collectOrigin |
| O3 | 闭包体尾表达式脱糖 `return`（箭头与块尾同口径）；未标注 ret 按体尾定型，`curRet` 兜底不再放掉 `=> new stack[…]` | desugar / ownership |
| O4 | 闭包 `Legal(ret)` 补捕获来源的 `in:`/`static`/`env` 令牌（`local:`/`place:`/`temp` 仍非法）；借用捕获视图绑定按视图 Origin 溯源（原 `placeRoot` 记 `local:sv` 误报）；`g()` 继承闭包值 Origin（`env`→`calleeOrigin` 已有，今生效） | ownership |
| O5 | `viewOriginTracked`：类型算不出且来源收集为空 → `out.add("unknown")`，三去向（ret / mut / 局部）一律拒 | ownership |
| `??` | `inferType`：`x ?? y` 定型剥空左操作数，null 字面量取右侧；`collectOrigin` seq 全操作数并集 | types / ownership |

## 矩阵对比（E27）

| | 接受 | 漏报 | 误报 | 新发现 |
| :-: | :-: | :-: | :-: | :-: |
| b-1 基线 | 290 | 160 | 68 | — |
| b-2 落地后 | 160 | 30 | 68 | 0 |

- 已修 130 格：臂内绑定 / `if is` / `catch` / `??` 直去 / `loop_outer` 与 `outer_block` 全去向 / `arr_unann` 全形态 / 闭包捕获与产出 / `subslice`、`struct_*` 经 mut 去向等。
- 残余漏报 30：多为 `accept_unverified`（jrt 观测不到但应拒——vec_slice 经下标/容器路径）与个别 `accept_bad`；逐条在 `known.json`。
- 残余误报 68：主体是 `val` 未标注字面量 / 数组触 `E0311`（声明类型本行不可见——属 b-3 typeOf 完备范围）与 `heap_field` 结构化拒绝（视图驻堆禁令属正确规则，矩阵期望待裁定）。

## 验证

- `tsc` 0 错误；`regress` **29/29**（E27 重落 `known.json` 后新发现 0）。
- E23 差分缺陷 0/0；E24 模糊缺陷 0/0、疑似误拒率 56.0%（与 b-1 持平——未新增误拒面）。
- E16 语料 302/302；E13 seed_10 20/20；std 零诊断（E15 208 条审计不变）。

## 生成器/实现摩擦补充

- `phiMoved` 的 `slot.origin = 并集` 原样可用——只补了 alts 输入侧。
- `arrlit` 定型取 `elem ?? 首元素 ?? fill ?? unknown`；`inferType` 对 `??` 的 null 左操作数回退右操作数（`null ?? v` 得 v 型）。
- 闭包捕获三态分化：`own/copy` 照旧 Origin；借用 `init` 为视图 → 视图 Origin、非视图 → `placeRoot`；简写 `fn[x]` 的绑定视图 → 绑定 Origin。
