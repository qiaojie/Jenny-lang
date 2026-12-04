# 开发日志：S2.1b 检查器默认拒绝（2026-11-02）

依据：[S2.1b 计划](../plan/archive/s2_1b_checker_fail_closed_plan.md)、[P-22 提案](../design/archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md)、S2.1 复验报告 §8（7 Blocker）。目标：把“检查器接受”的含义从“没发现问题”改成“证明过”。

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

---

# S2.1b-2 验收修复（2026-11-02，按 `docs/tests/2026-11-02_s2_1b_acceptance.md`）

验收结论 b-2 **不通过**（3 Blocker / 5 Major / 3 Minor）后的逐项修复记录。

## Blocker

| 项 | 现象 | 根因 | 修复 |
| :-: | :--- | :--- | :--- |
| B1 | `return if n>0 { val t: []u8 = p; t } else { p }` 误报 E0207 | 块形态臂的作用域在 `checkBranch` 汇合前已弹，臂尾来源退化为 `{unknown}` 把合法写法一并拦 | `checkBlock` 弹帧前把块尾 `expr` 的来源记入 `armOrg`；`checkBranch` 只在未记过时补记（不覆盖更深作用域的记录） |
| B2 | 闭包捕获帧内视图（`fn[s]` 捕获 `new stack` 视图）被拒 | `clLegal` 只放 `static`/`in:`/`place:`，不含捕获绑定的 `local:` 令牌 | 闭包 `Legal(ret)` 补全部捕获来源令牌（剔除 `unknown`/`temp`）；拦截点仍在调用/逃逸去向（`return g()` 处） |
| B3 | `var a: [3]u8 = …; return a` / `return m(a)` 零诊断（`[N]T`→`[]T` 隐式降级丢来源） | `collectOrigin` 对 `array` 类型无分支，去向感知路径 `destViewOrigin` 绕过追踪 | `collectOrigin` 顶层先判 `array` 类型：位置表达式取 `placeRoot`（局部→`local:a@seq`、mut 形参→`place:a`），非位置表达式记 `temp`——两条溯源路径都覆盖 |

- B3 附注：by-value `[N]u8` 形参降级返回**也应拒**（`place:a` 不可逃逸——实参副本存在本帧），`mut a: [3]u8` 合法（调用方位置）；jrt 的 `a[lo..hi]` 切片已建模 `hostCell/hostGen`，但整体降级（值→视图）仍无建模，登记为 jrt 待修缺口（同 39 号 §4 疑点）。

## Major

| 项 | 处置 |
| :-: | :--- |
| M1 名单污染 | 生成器修：`if_is`/`opt_wrap` 的 `val o` → `val ov`（消与去向 `var o` 同名冲突）；`rebind` `val v` → `val vb`（消 `vec_slice` 的 `var v`）；`if_arm_bind`/`match_arm_bind`/`rebind`/`clo_cap_*` 绑定全部补 `: ${vt}` 标注（消 30 条合法 `E0311`）；`struct_field`/`struct_method` 按 `str` 选 `BxS`；`heap_field` 期望改全拒（视图一律不得驻堆，含 `str` 字面量）；`vec_slice` 预备 `v.push(own 7)`（消空 Vec 切片 jrt OOB）；`demote` 两形态补标注。重落名单：**98 → 0**（真缺陷 30 格已修；E0311 噪声 30、期望写错 18、同名冲突 20 全部清出） |
| M2 `{unknown}` 半边覆盖 | `viewOriginTracked`：已知视图类型 + 来源集为空 → `{unknown}`；`collectOrigin` 的 `loop`/`island`/`pipe`/`opaque` 一律产 `{unknown}`（非视图位不消费来源，无害）。语料 E0207-N21 钉住：`return p |> id()` → E0207 |
| M3 无新增语料 | E0207-P6/P7/P8（B1/B2/B3 正例）+ N19/N20/N21（B3 负例 ×2、M2 负例）入语料；E0309-N1 期望补 E0207（非法 `{1,2}` 操作数脱糖为语句级临时视图——拒绝程序上的真实二次诊断） |
| M4 38 号与实现不符 | 38 号修正：O1 改记“出环写回”真实含义（含 `Moved`/`movedFields` 汇合）；O2 写明块臂在 `checkBlock` 弹帧前记忆的两档机制；§3 “仍接受”断言补验收 B1 注记；绑定处仍以 `isView` 为前提、下标未知目标按位置根两项**未实现**，登记 b-3/b-4 |
| M5 局部同名零诊断 | 按计划排 b-4 第 7 项（`E0317` 扩到局部作用域）；develop 同样存在 |

## Minor

1. 计划状态与指标表已随实测回填（本提交）。
2. 矩阵新增 `local_use` 去向（一切来源本地使用合法，只测误报）；非法格 `parse`/`vnext` 改显式跳过单列，不再计通过。E27 组合 804 → 938。
3. `develop` 已合入（P-21 Arena 提案、39 号重推；两处 README 冲突按验收 §6 两行都保留）。

## 矩阵与验证（修复后）

| | 组合 | 接受 | 异常 | 备注 |
| :-: | :-: | :-: | :-: | :-: |
| E27 | 938 | 308 | **0** | 漏报 0 / 误报 0 / 显式跳过 0 |
| E28 | 209 | 45 | 45 | 不变（b-3 范围） |
| E29 | 58 | 12 | 12 | 不变（b-4 范围；码不符 26 单列） |

**变异复验**（临时副本逐项关实现，跑 E27）：关 O2 臂来源记忆 → +20 异常；关 O1 出环写回 → +81 异常；关 O5 `{unknown}` 兜底 → E27 不动（结构性兜底，矩阵不产该形态），但语料 E0207-N21 失守——矩阵与语料互补生效。

**前节归因更正**（M1 教训，如实登记）：b-2 落地节“残余漏报 30 多为 accept_unverified”实际都是 accept_clean 误判；“残余误报 68 主体是 E0311 属 b-3”不成立——其中 20 条是 B1 真回归、18 条是 `heap_field` 期望写错、30 条是生成器未标注噪声；“未新增误拒面”不成立。指标分母已按修正后重落（§2 指标表）。

**验收探针复核**：`return a` / `return m(a)`（局部数组降级）→ E0207(local:a@0)；`return p |> id()` → E0207(unknown)；臂内绑定 / 捕获帧内视图 / `mut` 形参降级 → 零诊断放行。E16 语料 370 条 run 308/308；`tsc` 0 错误；std 8/8 零诊断；`--catalog` 309/309。

**全量回归与模糊**：`regress` 29/29（E23 缺陷 0/0、疑似误拒 33→35；E24 缺陷 0/0、误拒率 56.0%→58.3%——`{unknown}` 兜底与局部数组降级属 P-22 有意收紧，已按计划在清单登记说明）。独立种子 **6061 ×5000**（3686 变异体）与 **8123 ×5000**（3778 变异体）：健全性缺陷 **0（内存）/ 0（类型）**，误拒率 58.1% / 59.2%（同口径说明）。`develop` 合入后回归复跑仍 29/29。

## b-2 复验修复（2026-11-02，验收报告 §8：R1/R2 + M1/M2 + Minor1/2）

按 [验收报告](../tests/2026-11-02_s2_1b_acceptance.md) §8 逐项修复。首轮 3 Blocker 与 M1–M4 已关闭，本轮修复复验新发现的 2 Blocker：

| 项 | 修复 |
| :-: | :--- |
| R1 视图数组元素读取误报 | 根因：B3 的数组拦截不分去向——`collectOrigin` 顶层对所有 `array` 类型取 `placeRoot`，数组值去向（绑定为 `[N]T`）与元素读取都被误降级。**改为去向分流**：`collectOriginIn`/`viewOriginTracked` 只在去向为 `[]T` 切片（或无去向的视图消费）时降级取 `placeRoot`/`temp`；去向 `array` 按值语义逐元素溯源。下标再分两情形：元素是视图（`[N][]T`）取宿主绑定 Origin（元素内存储值）；元素是标量而结果是子切片（`a[i..j]`）取容器位置根。分支臂尾为数组时记两本账——`armOrg`（视图去向/降级令牌）与新增 `armOrgArr`（数组去向/元素令牌），消费侧按去向取用 |
| R2 管道视图来源不可证 | `pipe` 不再归 `{unknown}`：core 节点加 `at` 字段记录 `_` 插入位（原脱糖丢弃占位索引是既有缺口）；`collectOrigin` 按「left 插第 at 实参位」构假调用走 `callApply`，拿不到契约才 `{unknown}`；`checkPipe` 的 left 模式判定同步按 `params[at]`（原硬编码 `params[0]`）；`gen.ts` 补 `PipeExpr` 发射（此前 `|>` 程序一律标「不可执行」——`x |> take()` 的 own 移交经被调签名解析 `mode`） |
| M1 矩阵缺中转 | TRANSITS 新增 `arr_elem`（`[2]VT{fill:e}` 读 `[0]`）、`for_elem`（`for x in av { dv = x }`）、`pipe_id`（`(e) |> id()`）；E27 组合 938 → **1085** |
| M2 `jrt` 两处已知缺口 | 按总计划 §5 登记为 J1（`[N]T→[]T` 整体降级无运行期建模——E0207-N19/N20 拿不到运行级验证）与 J2（右值切片实参 + 被调内覆写 → `STALE_REF` 误报，`develop` 上相同，裁判误报合法程序），安排 b-3 开工前修完，与 39 号 §4 合并 |
| Minor1 E0309-N1 连带 E0207 | 非法 `new stack` 操作数改脱糖为 `opaque`（不可证值），不再连带语句级临时视图诊断；语料期望回退为 `E0309` |
| Minor2 `{unknown}` 文案 | E0203/E0207 在令牌含 `unknown` 时补「证不出 → 默认拒绝」释义（P-22 §2.2） |

**语料**：E0207-N21 改写为 `s |> id()`（局部视图经管道逃逸，验收指定）；新增 P9（`p |> id()` 正例）、P10（视图数组读元素 / `for` 遍历正例——驱动按 J2 回避：先绑定切片再传参）。E16 共 372 条，run 310/310。

**验证**：E27 1085 格异常 **0**（漏报 0 / 误报 0）；E28 45、E29 12 不变（b-3/b-4 范围）；`tsc` 0 错误；`regress` **29/29**（E9 语义管道 own 移交断言回绿、E23/E24 缺陷 0/0，误拒率 58.3%→62.8%——`{unknown}` 与降级收紧方向不变）；`--catalog` 309/309；std 零诊断。独立种子 **31415、161803 各 5000 次**：缺陷 **0（内存）/ 0（类型）**（变异体 3774 / 3799，误拒率 57.8% / 57.6%）。

**过程中的两次自回退**（如实登记）：① 曾把 `PipeExpr` 在脱糖层降为普通调用——`p |> take()` 的 own 移交依赖被调形参模式，AST 直接降到 `call` 会丢模式并破 E9 断言（E0211 顶掉 E0201），回退为 `pipe` 节点 + `at` 字段方案；② `arr_unann` 矩阵一度整行 accept_bad——`a[i..j]` 子切片被我首版 `hostViewOrigin` 改动误取绑定 Origin（标量数组恒为空），按「元素是视图取宿主 Origin、标量子切片取容器位置根」重新分情形后回净。

## b-2 二次复验修复（2026-11-02，验收报告 §9：Q1/Q2 + 1 Major）

按验收报告 §9 修复——数组溯源的同一条「去向分流」规则缺了两个落点：

| 项 | 修复 |
| :-: | :--- |
| Q1 视图数组区间下标漏报 | `ss[0..1]` 产出的是指向数组存储的 `[][]T`——与元素类型无关，源 = 容器位置根。`collectOrigin` 的 index 分支把区间判定（`Range`/`RangeInclusive`）提到 `isViewTy(targetTy)` 之前：`array` 目标一律 `placeRoot`/`temp`（`array<view>` 本身也是视图类型，原判序会漏进「下标穿过视图边」路径取元素 Origin） |
| Q2 按值视图数组传参误报 | `callApply` 的 `in:` 令牌原来用无去向的 `viewOrigin(实参)`——`h(a: [1][]u8)` 的实参 `ss` 被降级为 `local:ss`。改按形参类型 `collectOriginIn(p.ty, a)`：数组形参取实参元素来源（值语义 `In(a) ↦ 元素 Origin`），切片形参才降级 |
| M1 矩阵补格 | 新增 `arr_sub`（`av[0..1]`，结果 `[]vt`——恒非法，local_use 等四类去向不可表达故跳过）与 `arr_arg`（`hel(av)` 按值传 `[1]VT`，合法性随来源）；E27 组合 1085 → **1155** |
| M2 J1/J2 登记位置 | 按验收要求移入[总计划 §8.8](../plan/next_full_implementation_plan.md)（§5 通道规定的登记处）；s2_1b 计划 §5.1 保留索引并指向该节 |
| M3 P-07 §3.3.2 窄化 | E29 新增 `E0345_idx_narrow` 格：`v[0] != null` 不窄化后续 `v[0]`，`i64?` 进 `i64` 位命中 `E0345`（59 格、命中即通过） |

**语料**：E0207-N22（`return ss[0..1]` 逃逸）、N23（`h(ss)` 传局部视图元素逃逸）、P11（`h(ss)` 传调用方视图元素合法回返）。E16 共 375 条，run 313/313。

**验证**：E27 1155 格异常 **0**；E29 59 格新格命中；`tsc` 0 错误；`regress` **29/29**（E23 干净 137、E24 缺陷 0/0、误拒率 62.8%→61.0%——Q2 放宽了按值数组传参的合法面）；`--catalog` 309/309。独立种子 **555777 ×5000**：缺陷 **0（内存）/ 0（类型）**（3750 变异体，误拒率 58.4%）。

**机制收敛说明**：R1/Q1/Q2 三处修复后，数组溯源的完整规则是——「去向 `[]T` 或区间下标产出切片 → 容器位置根；去向 array / 按值形参 / 元素读取 → 元素内存储值 Origin」。两条判据（去向 kind、下标形态）都先于 `isViewTy` 判定，因 `array<view>` 同时是数组与视图。

## b-2 前置缺口修复：jrt J1/J2（2026-11-02，总计划 §8.8）

b-3 开工前按用户指示先修 `jrt` 两处缺口。实现：

| 项 | 修复 |
| :-: | :--- |
| J1 `[N]T→[]T` 整体降级无运行期建模 | `jrt` 新增 `demote(place, site)`——数组记录位置降级为指向宿主存储的视图（`hostCell`/`hostGen` 追踪，与 `a[0..N]` 区间切片同一建模；非数组目标按位置读值通过）。`gen.ts` 新增 `demoteSlice(e, want, span)` 在去向前端发射，覆盖七类切片去向：被调形参入槽（`declParams`，含间接调用）、`return`（`retValue`）、`val`/`var`/`const` 绑定、对切片声明绑定的赋值（`assign` 按 `declTypes` 查去向）、记录字段槽与字段默认值（`fieldValue`）、数组 `fill`/位置项槽（`ArrayHead`）。**关键**：降级须在位置级（`gplace`）求值——值级先复制记录会丢掉宿主链接 |
| J2 右值切片实参误报 `STALE_REF` | 根因：非 `mut` 形参入槽直接存实参 `Loc`——右值临时槽被 `use` 一次即移出，第二次读取按移出判。新增 `jrt.stabilize(place, site)`：右值临时槽移出值入形参槽（物化），普通位置原样返回保持借用（`copy` 对 box/dyn 等 UniqueMove 会重复句柄——首版 `rt.use(a_i)` 全量物化致 `heap dyn` 双重析构，据此改判）。`mut`/`self` 仍为位置引用以回写 |

**验证**：N19/N20 绕过检查器复跑——`bad` 均报 `UAF`（`m`/`main` 放行，宿主驱动持有仍存活）；`f(b[0..2])` 右值实参 + 被调内 `h = p` 覆写链不再误报；反例不松动——`a` 覆写后降级视图访问仍报 `STALE_REF`。`jrt_tests` +5（demote UAF/STALE_REF/直通、stabilize 物化/借用）、`exec_tests` +5（端到端正反例），E18 40 passed、E20 44 passed。`tsc` 0 错误；`regress` **29/29**；E23 干净 137、E24 缺陷 0/0（误拒率 58.8%）；E27 1155 格异常 0；`--catalog` 309/309；std 8/8 零诊断。独立种子 **88888、207711 各 5000 次**：缺陷 **0（内存）/ 0（类型）**（变异体 392 / 375，误拒率 56.3% / 59.1%）。

**过程登记**：`demote` 首版只接到 `val` 绑定——`var`/赋值/字段/构造槽漏挂（`var s: []u8 = a` 一度只复制记录、`return s` 降级才指到 `s` 自身），补齐全部切片去向后宿主名正确归因 `a`。另发现相邻缺口登记为 **J3**：`lwrite` 路径 0 透写引用槽不翻 `gen`——`mut` 形参覆写调用方存储不使借位视图失效（位置写自身须保有效，需位置/内容双代际；随 39 号 §4 一并处置，不阻塞 b-3）。

## b-3 定型完备与 fail-closed 兼容（2026-11-02）

按 b-3 计划落地「acceptance = proved」在类型检查层的完整闭环。表面 `typeOf`/`assertCompat` 与 core `inferType`/`branchValue` 双侧同步。

**typeOf 补齐**（约束来源⑤⑥⑧⑩⑬ 的表面层落地）：

| 形态 | 定型规则 |
| :--- | :--- |
| `!e` / `-e` / `~e` | 先查 `@operator` 签名返回；无签名时 `!`→`bool`、`-`/`~`→操作数类型 |
| `x ?? y` | 左操作数剥 `TypeNullable`；剥不出取右操作数；字面量端点按自然型兜底 |
| `a catch b` | 值位 = inner 剥空（`T!E`→`T`、`T?`→`T`）与 body 产出的合流，两侧都过 `assertCompat` |
| `fn[…](…) -> R {…}` | `TypeFn{params, paramModes, ret}`；未标注返回时块体按 `void`、表达式体按体定型 |
| `[x, y, …]` | 数组字面量 `[N]T`（元素定型 + 字面量自然型兜底） |
| `x \|> f(a, _)` | 合成 `CallExpr`（`_` 位插入 left，缺省首参）按被调返回定型 |
| 顶层函数名 / `TypeQueryExpr` / 元组 | `TypeFn` / `usize`+`u64` / 逐元 `TypeTuple` |
| `p?.m` | `T?` 上成员访问 → `M?`（抽 `memberTyOf` 与 `FieldExpr` 共用：Range 字段、类型形参候选、内建字段式成员 `s.len`、结构体字段） |
| `"lit"[i]` / `v[lo..hi]` | 字面量目标按自然型；`Range` 下标 → `str`/`[]T` |
| `if` / `match` 值位 | 臂内绑定经 `blockTailEnv` 进 env、`if is`/`match` 模式经 `bindPatternEnv`；never 臂剔除；两臂不一致 → null |
| `loop`/`island`/发散 | `DivergeExpr` 与发散臂定型 `never`（core `branchValue` 镜像剔除 `return/raise/break/continue` 收尾臂） |

**assertCompat fail-closed**：`act === null` 不再静默放行——`probeRef` 三态归因：`external`（跨模块/导入宿主、`dyn` 外部 trait、类型形参外部约束）、`gated`（`gc/raw/arena/handle/borrow/shared` 延迟存储域宿主）、`reported`（值位未知名=E0347 域、可见宿主未知成员=E0339 域、含 int/float 字面量=checkLit 定向域、程序已带诊断）；皆不归 → **`E0348_TYPE_NOT_PROVABLE`**（登记入 next/08，语料 E0348-N1/P1）。

**其余修补**：`fullRet(null)` → `void`（无 `->` 标注语义）；数组长度比较进 `compat`（`[3]u8` ≠ `[4]u8`）；`checkLit` 数组字面量逐元素定向期望元素类型（`[N]u8{…}` 的 `i64` 字面量按 `u8` 定向，不再整体 `[N]i64` 比较）；解析器 `(T)` 单元素按分组（`([]u8)?` 可写可空切片，矩阵 `opt_wrap` 生成 `(${vt})?`）；`checkLit` 闭包捕获绑定进 env（`fn[k = mk()]` 体内 `k` 可见）。

**边界裁断**：int/float 字面量不给 `typeOf` 自然型（`1<<8` 进 `u64` 位由 checkLit 上下文定向，整体定型会假阳性 E0345）；`[]T?` 按规范是「元素可空的切片」非「可空切片」，矩阵生成器原写法即错因。

**验证**：`regress` **29/29**；E27 1155 格 / E28 209 格 / E29 59 格异常 **0**（E29 余 7 项已登记 wrong-code 属 b-4 名字解析域）；语料 377 条 run 315/315、误报 0；sema/type_tests 全过（T24 字面量移位、T37 上下文元素定型、M3 `&&` 臂内 own、`fn[p]` 块体闭包）；`tsc` 0 错误、std 8/8 零诊断；种子 **777001 ×3000** fuzz 缺陷 **0/0**（误拒率 58.0%）。E0348 全语料实发 0 次——现有形态全覆盖或已正确归因。

## b-3 独立验收修复轮（2026-11-03，`docs/tests/2026-11-03_s2_1b_3_acceptance.md`）

复验判 b-3 不通过（6 Blocker / 5 Major / 2 Minor）。按报告 §5 顺序：先修矩阵让缺口可见，再修误报、收口 fail-closed、补漏报、同步规范。

**M1 矩阵修复**：E28/E29 改标注写法（`val t: i64 = …` 替裸表达式位、修 `ib` 自引用/`arr_lit`/`cast` bool 产出/`rebind` 未标注）、收编 195 格同形态正例组、补 `extra` 专项格（`arrlen`/`idx`/`binop`/`qq`/`catch`/`heap`/`arrow`/`gen`/`comp`/`match`/`w0303`）；`posStmt` 下标列括号化。生成器修复后真缺口全部暴露（92 格异常）。

**B5 误报**：`memberTyOf` 剥 `heap`/TypeRef/`TypeNullable` + 泛型实参替换；`sigOf` 补 fn 类型字段被调与任意表达式被调两条路径。正例组全通过。

**B3 数组长度**：`typeOf` 数组字面量写实长 `[N]T`；`compat` 经 `lenValOf`（`lenExpr` → `evalArrayLen`/`evalConstTypeQuery`）按值比较，`0x3`=`3`、`[sizeof<T>()]` 走 CTFE，求不出按原文、一侧写定一侧求不出保守拒。

**B1+M3 fail-closed 收口**：`reported` 归因必须 `errReportedAt` 命中同 span 真实错误级诊断（`checkDeclRules` 传 resolver 先验诊断）；`probeRef` 收窄——字面量叶子不再无条件豁免、catch binder/match scrutinee 按真实作用域进 env、`static` 与 `import c … as m` 别名入 `importedNames`、延迟域绑定类型（`s: arena str`）归 `gated`、推不出的绑定仍记 `OPAQUE`（名字已声明不走 E0347 域）。

**B2 下标 `isize` 裁定**：`checkIndexExpr` 统一读/写/复合赋值下标——标量须 `isize`、区间端点 `isize`、字面量与字面量复合式由 checkLit 定向；结构性类型（数组/元组/fn/可空）作下标报 E0345。语料随行：E0711 系列、`ring_buffer.jni` `head`/`tail`、sema T17/T18 参数改 `isize`。

**B4 无尾值分支**：`armBlock`/`voidOk`——无尾非发散臂按 `void` 计，void 只进 `void`/`<opaque>` 位；`if` 缺 else、`match`/`catch` 无尾臂同判。`armDiverges` 修 `loop`/`island` 不误判发散（可完成）。`env` 落 `OPAQUE` 修复 arena:302 审计。

**B6 漏报**：`??` 左位按 `want?` 右位按 `want`；箭头闭包体 `=> e` 按声明返回 `assertCompat`；泛型字段/方法经 `memberTyOf` 实参替换；复合赋值补 `assertCompat`；`checkBinaryCompat` 非数值字面量操作数拒（`1 + true`、`"a" - 1`），`==`/`!=` 除外（字符串/布尔相等合法）。

**收尾三处真缺口**（矩阵与语料暴露）：
1. `checkBinaryCompat` 字面量侧 `typeOf=null` 早退——`ltF`/`rtF` 以自然型补位（`s & 3`、`[1,2] & 3` 报 E0345），但标量字面量按对方类型定向不判（`u64 == 0` 的 `0` 定向 `u64` 不按自然 `i64`）；`literalNaturalType` 容器保结构型（`[1,2]`→`[2]i64`、`1..3`→`Range`），`scalarLiteralOnly` 拆出（`[1,2]` 不进 `isize` 位）。
2. `knownName` 补 `SPECIAL_NAMES`（`void`/`AnyError`/`Range`/`RangeInclusive`）——`void` 函数结果进值位、`err`（AnyError）进 `i64` 不再宽松放行。
3. `gen.ts` fn 类型字段调用（`w.hf(n)` 的 `hf: fn(isize)->i64`）按 `exprDeclType` 判 TypeFn → `rt.callFn` 字段值调用，不走方法分派（jrt 原报「未定义的方法」）。

**M4**：`typeOf` 补 `IsTestExpr`(→bool)/`LiteralExpr`/`AwaitExpr`/`SpinExpr`/`ErrorExpr` 显式分支 + `default: never` 穷尽断言；`inferType` 同补——新增表达式形态编译失败。

**M2 规范同批**（core/01）：§1 下标规则改写 `isize`（替换「任意整型按 i64 域」）、§1.1⑧ `isize` 域、§1.4① 增下标检查位（读写复合同一判定）、§1.4② 定长数组「长度相等且元素兼容（按值/CTFE）」、§1.4⑤ 例外收窄——删「字面量豁免」条款（无裁定依据）、补 `jrt` 裁判句（参考执行的裁判，非运行期兜底）、`E0339` 标明过渡态（b-4 补全）。

**M5 用例同行**：E0345-N11..N18（数组长度、无尾臂、`??` 右、catch 合流、下标非 `isize`、bool 进算术、箭头闭包返回、heap 字段型错）+ E0345-P7（never 吸收/catch 合流/`??` 左可空/`(T)` 分组/heap 字段正例）。

**变异自检**（报告 §7 要求）：删 `compat` 定长比较 → 矩阵报 `arrlen` 3 格；`reportUnprovable` 改回放行 → 矩阵报 `scrut_gap` 等 3 格。均检出。

**验证**：`regress` **29/29**；E27 1155 / E28 622（含 195 正例格）/ E29 59 格——异常 **0 / 0 / 7 项已登记**（`E0347/*` 名解析格 = b-4 域；另 24 格「拒绝但码不符」fail-closed 达成）；E16 386 条 run 324/324 误报 0；`tsc` 0 错误、std 8/8 零诊断、E15 D3 审计 8 项（基线 6→8：core/01 §1.4 示例块与 next/04 arena:302 各新增 1 条；其中 2 项实为 i64 下标 E0345 而非真门禁，二次复验裁定 A 后自动恢复）；种子 **31337、555777 各 3000** fuzz 缺陷 **0/0**；`--catalog` 309/309。**m1**（回测清单 E2 行 119→120 码）与 **m2**（E29 口径统一「7 项已登记」）已修。

**挂账**：E29 的 24 格码不符（`E0339/*` 各形归 E0348、`E0347/ret|ann` 归 E0345、`E0313_arg/rebind`）与 7 项 E0347 格异常同属 b-4 名字解析域，随 b-4 关闭；b-3 待独立复验。

## b-3 二次复验修复轮（2026-11-03，同报告 §7 复验结论：4 Blocker / 4 Major / 3 Minor）

**R-M1（裁定 A 落地）**：`checkIndexExpr` 与区间端点改 `compat(isize, ·)` 兼容位判定（含可证性前置：推不出走 `reportUnprovable`）；撤回上轮纯为旧判定的 `i64`→`isize` 改写——`benchmarks/seed_10/B01_ring_buffer/ring_buffer.jni`、E0711 系列（N1/N3/P1）、E0227-N1/P1、E0326-N1/P1、35 号语料、`type_tests`/`freeze_tests` 全部按 `git checkout f672de5~1` 撤回逐条核对；E0345-N15 反例改 `u8` 下标（i64 在裁定 A 下合法）；E28 `idx/*` 补 i64/i32/i8 正例与 u8/usize 反例。

**R-B1（可空宿主）**：`memberTyOf` 不再剥 `TypeNullable`——`heap? Ib2` / `Ib2?` 未窄化读字段判 E0345；`reportUnprovable` 可空宿主归可证型错而非 E0348；`if h != null`、`?.` 链、`is some(v)` 窄化路径仍接受。

**R-B2（常量泛型）**：`sigOf` 调用点按实参数组长度推 `const N`（`g<const N: i64>(a: [N]u8)` + `b: [3]u8` → N:=3，含 `[N]u8` 返回与 `A<3> { d: [N]u8 }` 实例化字段替换后再比长度）。

**R-B3/R-B4（结构性收口）**：`assertProvableOperand` 统一覆盖二元两侧、`!`/`.as` 操作数、`<<`/`>>`、match/for/is 语句位 scrutinee 与无尾值臂进值位；`checkIndexExpr` 推不出走 `reportUnprovable`；`checkPatternShape` 拦 `some`/`ok`/`err` 模式形态不符（不绑 OPAQUE）；`literalNaturalType`/`literalValued` 区分逻辑运算（`a[true && true]` → E0345）；调用类型名 `u64(x)` 判 E0345（`typeNameCallee`，backend `rt.extern` 回退静默错码一并封死），语料改 `.as<u64>()`。

**R-M2（gated 归因对应真实门禁）**：`gatedPending` 记账式收口——接触点先归 gated 登记，模块扫完统一结算；`moduleGated` = `featureGate(file)` ∪ `checkTypeWellformed` 的 E0109（顺序无关）；`type_wellformed` 补延迟域属主类型名门禁（`DEFERRED_HOSTS` 上移 `predicates.ts`，`FiberLocal`/`BumpArena`/锁族在类型位发真实 E0109，本模块同名声明豁免）；`--allow-vnext` 透传 `checkModule` 抑制该门禁码输出（与前端 featureGate 旁路同义），vnext 语料口径不变。

**R-M4**：`sigOf` FieldExpr 字面量接收者兜底 `inferLiteralTargetType`（`"abc".len()` 恢复接受）。

**规范同批**：core/01 §1 下标规则改「`isize` 兼容位（无符号整型须显式 `.as<isize>()`）」+ §1.4① 同口径 + 两处 `i64` 域残句（core/01 §1 尾部、core/04 L273）改 `isize` 域。

**用例同行**：语料新增 E0345-N19/P8（常量泛型实例化长度不符 / 调用点推导正例）、N20（`some` 模式形态不符）、N21（`true && true` 进下标位）、N22/P9（可空宿主未窄化读字段 / 窄化正例）、E0348-N2（match/for/is 语句位 scrutinee 推不出）共 7 条；E28 新增 `genc/*` 6 格与 `nullh/*` 4 格。

**验证**：`regress` **29/29**；E27 1155 / E28 638（+16 格）/ E29 59 格——异常 **0 / 0 / 7 项已登记**（口径同上轮）；E16 393 条 run 331/331 误报 0；`tsc` 0 错误、std 8/8 零诊断、E15 211 条（D3 8→15、D3f 39→34——清单已重落；其中 12 项为真门禁 E0109 命中，`next/04:302` E0311、`next/04:345` E0106、`next/05:300` 解析诊断为候选卷既有普通诊断非门禁码，R3-m1 说法修正 2026-11-03）；种子 **998877 ×3000** fuzz 缺陷 **0/0**；`--catalog` 309/309；跳过审计 gated 9 次均对应真实 E0109（R-M2 收口）。**m1**（日志 E16 315→324）已修；**m2**（external 宿主成员调用、`fn` 值进标量位）与 **m3**（`p?.m()` 语义未定）登记计划 §5.2。

**挂账**：同上轮——E29 码不符与 7 项 E0347 格异常属 b-4 域；b-3 待独立复验。

## b-3 三次复验修复轮（2026-11-03，同报告 §8 复验结论：4 Blocker / 2 Major / 3 Minor）

**R3-B1（可空宿主写路径）**：`lvalueType` 遇 `TypeNullable` 返回 null → `skip(assign)` 静默放行的洞收掉——`AssignStmt` 目标路径逐段走查（含复合赋值与下标写），遇可空宿主报与读侧同一条 E0345；`mut` 绑定 + 窄化后写仍接受。

**R3-B2（常量泛型完备）**：① `substTypeParamsStatic` 修 `len`/`lenExpr` 不一致——`N:=M` 转发时 `len` 跟随转发名（`IdentExpr` 不再落回旧名）；② `typeArgCompat` 补常量形参以 `TypeName` 表示时按名比较（`A<M>` vs `A<K>` 拒、`A<M>` vs `A<M>` 受）；③ `fieldType` 构造头省略实参按字段值统一推导 `ctorArgs`（`A { d: b }` → `A<3>`），推不出回落形参自身保持 fail-closed；④ 显式泛型调用 `g<3>(b)`——`CallExpr.typeArgs` 新字段、expr_core `<` led mark/reset 前瞻（干净 `TypeArgList>(` 才采纳，否则回落比较，`a < b > a` 不回归）、`sigOf` 显式实参支 E0346 个数 / E0345 种类；⑤ `unifyForParam` 结构化合一替代逐项推导（裸名 / 数组长度位 / 名义实参嵌套 / 可空切片元组递归），`typeOf` 的 ConstructExpr 结果类型同走合一（`A { d: b }` 结果带 `A<3>`，`h3(a)` 不再 `A vs A` 误拒）。

**R3-B3（名义实例实参逐个比较）**：`compat` 的 TypeName 分支比较 `segArgs`——`B<bool>`/`B<i64>`、`Gn<3>`/`Gn<4>`、枚举实例混用全部拒；类型形参同名同形保持接受；`typeArgCompat` 常量实参按 `evalConstVal` 值或标识符同一性比较。

**R3-B4（`?.` 可空字段压平）**：`OptChainExpr` 定型——成员类型已是 `TypeNullable` 时不再外包一层（`a?.b` 于 `b: B?` 得 `B?` 非 `B??`）；两级链 `a?.b?.x` 定型走通；`B?` 进 `B` 位仍拒。

**R3-M1（延迟属主门禁豁免）**：`checkTypeWellformed` 的 `DEFERRED_HOSTS` 门禁豁免——本模块同名类型、导入名、声明子树内全部类型形参不拦；多段路径只有裸名可解析到内建才拦；未豁免裸名仍发 E0109（E0109-N2 对照）。

**R3-M2（for 迭代源可证可迭代）**：`mayBeIterable` 判定——数组/切片/`Vec`/`Range`/`RangeInclusive`/`str` 与类型形参、未知导入名（能力域）受；可空/bool/数值标量/已知 struct/enum（无迭代建模）/函数/Result/元组/引用形拒 E0345。core/01 §1.4 第 1 条改写「可迭代为正面可证条件，已知不可迭代拒 E0345」。区间字面量端点无上下文时 E0312 为基线既有口径（非本轮回归）。

**J4（顺带修复）**：`jrt` 新增 `optChain`——`?.` 链段统一求值：null 逐级短路；位置宿主 `subLoc`+`use`（保字段级活性与复制语义）、物化右值宿主 `field`；`gen.ts` `OptChainExpr` 统一发射，连带修好一级链作用在右值宿主上的同类崩溃。总计划 §8.8 转 ✅。

**规范同批**：next/00 PostfixOp 增显式泛型调用实参支（`f<A, 3>(x)`），`grammar-sync`/`grammar-check` 四方一致；core/01 §1.4① 可迭代条款改写。

**用例同行**：语料新增 14 条——E0345-N23～N26（可空宿主字段/复合/下标写目标，含嵌套）、N27～N29（for 源不可迭代）、N30～N31（实例实参逐个比较）、P10（常量形参转发全套）、P11（`?.` 压平）、P12（延迟属主豁免正例）、E0348-P2（两级链可证）、E0109-N2（未豁免裸名对照）；E28 新增 `nullh/*`、`gix/*`、`genc/*` 三族格至 671；`jrt_tests` +2（optChain 三态 + STALE_REF 保持）。

**验证**：`regress` **29/29**（E18 40→42、E23 差分基线重落 142/42/0/0）；E27 1155 / E28 671 / E29 59 格——异常 **0 / 0 / 7 项已登记**（b-4 域不变）；E16 407 条 run **345/345** 误报 0、覆盖 113/113 码；`tsc` 0 错误；`--catalog` 309/309；grammar-check 零漂移。

**挂账**：J3（mut 形参内容代际）、m2-a/m2-b、m3（`p?.m()`）、m4（裸形参 `is some`）、E29 码不符与 7 项 E0347 格异常（b-4 名字解析域）。b-3 待独立复验。

## b-3 四次复验修复轮（2026-11-03，同报告 §9 复验结论：4 Blocker / 3 Major / 4 Minor；P-22 §4 第 10、11 项裁定落地）

**R4-B3（显式泛型调用，§1.5.1 消歧）**：`p.m(n) + p.m<i64>(n)` 形态暴露 `<` led 的 bp 低于 `+`、右操作数内不触发被错解为双比较——拦截从 led 提升到 `parseExpr` 主循环 bp 检查之前的后缀级：`left` 为 `IdentExpr`/`FieldExpr` 时试 `TypeArgList`，`>` 后随 `(` 即采纳（不回落）、否则 `mark()`/`reset()` 完整回滚（记号位、诊断、`splitShr` 拆分日志一并复位——`i < n >> 1` 恢复比较解析）。`isConst` 判定修 `=== true`（`i64` 不再误判常量实参）；`genericArityOf` 集中非泛型显式实参判定 → E0346 统一带括号写法提示（含 assertCompat「不可调用」路径）；显式实参个数不含 impl 头形参（`g.m<i64>()` 于 `impl Gb<T>` 的 `m<U>` 正确计 1）。

**R4-B3 运行期**：泛型方法 `p.m<T>`/`p.m(n)` 的 `__td`/`__ts` 字典形参此前被 `self` 顶位——`emitMethodAndOp` 包装层按实参值 `rt.dictOf(__a[1], site, null)` 现推字典，泛型结构上的泛型方法端到端走通。

**R4-B4（递归位相同性，裁定第 10 项）**：新增 `typeSame`——切片/定长数组元素、名义与枚举实例实参按相同性递归（`[3]i32`↛`[3]i64`、`[]i32`↛`[]i64`、`Vec<bool>`↛`Vec<i64>`、`Gb<bool>`↛`Gb<i64>` 全拒）；元组元素与 `T?` 内层仍走 compat 拓宽；两侧任一名不可证归能力域。配套两处放行：实参位全空=未实例化（`Vec.new()` 的裸 `Vec`/`Vec<T>` 占位）按能力域过位——修掉 `Vec.new()` 进 `Vec<gc DomNode>` 字段位的误拒（spec_audit D3 16→15 复原）；`typeArgCompat`/`typeSame` 对未绑名（占位 `T`/`<opaque>`）能力域放行，已声明类型形参仍严格。

**R4-B1/B2（构造头实参按期望类型定型）**：`sigOf` 变体支按载荷推 `owner.typeParams`（`O.S(n)` → `O<i64>`）；`assertCompat` 期望类型回填——实际为裸枚举/记录构造头、期望带实参且头同名时实际定型为期望实例（`O.N` 进 `O<i64>`、`B{v:1}` 进 `B<u8>`）；`B{v:999999}` 字段级仍精确报 E0313；`Gt.S(true)` 进 `Gt<i64>` 拒。

**R4-M1（Self 代入）**：`sigOf` 接收者方法替换先代属主形参再 `substSelf(..., bt)`——`Gb<bool>.me()` 定型 `Gb<bool>`、`.v` 得 `bool`、`Gb<bool>` 进 `Gb<i64>` 位拒。

**R4-M2（包装容器可迭代）**：`mayBeIterable`/`elemOf` 剥 `TypeRef`/heap 形（`for x in heap Vec<T>` 受、元素型得 `T`），可空壳不剥（`Vec?` 仍拒）。

**R4-M3（`enumerate` 登记，裁定第 11 项）**：next/10 登记表为 `Vec<T>`/`[]T`/`[N]T` 各补 `enumerate` 行（注内建 `iter fn`、引用修正为 §7.2——规范 306 行原 `§7.4` 引用同步修正）；`builtin-sync` 340→343 方法；`parseCoreTypeStr` 补元组与顶层逗号切分（`Vec<(isize, T)>`）；checker 两处 `enumerate` 豁免特判移除（登记覆盖）；`ForStmt` 双绑定按二元负载解构——`(isize, T)` → `i:isize`/`x:T`，绑定注解与分量相容校验，已知非二元负载配双绑定报 E0345（fail-closed），元素/负载类型与绑定注解分开推导（注解不驱动区间端点）。

**Minor 与行为变化说明（m1/m4）**：本轮 fail-closed 扩张使误拒面整体上移——① R3-M2 迭代源门禁（已知不可迭代拒 E0345）、② 双绑定非二元负载新拒、③ 递归位不变式三条均为「原静默放过→现报错」的行为变化，按裁定登记；`Vec.new()` 裸实例误拒已当场修掉（见 R4-B4），其余误拒走 fuzz 疑似误拒率与差分监控（本轮 62.0%，与上轮 68.8% 同量级、构成为内存规则拒绝为主）。**m2**：`fn` 值进泛型实参位并入计划 §5.2 m2-b；**m3**：core/01 §1.4 写明 `str` 按 `char` 迭代、`String` 经 `.as_str()` 取视图。**J5**（新发现，与本轮无关的既有缺口）：`for` 遍历本地绑定容器（`val v = mk()`/`Vec.new()`）元素读报 UAF `<临时>`，形参位正常——登记总计划 §8.8/本计划 §5.1。

**用例同行**：语料新增 10 条（E0346-N3/P2、E0345-N32～N36/P13/P14、E0313-N3）；E28 新增 `for/*`、`gcall/*`、`inv/*`、`genctor/*`、`self/*` 五族 24 格至 695；`impl Gb<T>` prelude 扩 `gm<U>`/`me` 两方法。

**验证**：`regress` **29/29**；E27 1155 / E28 695（+24 格）/ E29 59 格——异常 **0 / 0 / 7 项已登记**（b-4 名字解析域不变，本轮定性 E0347/ret+ann 码不符同属该域不另修）；E16 417 条 run **355/355** 误报 0、覆盖 113/113 码；E15 211 条复原（D1 20、D3 15——enumerate 引用改 §7.2 消去 6 条假深层引用、gc 卷 `Vec.new()` 误拒修复消去 1 条假 D3）；`tsc` 0 错误、std 零诊断、`--catalog` 309/309、grammar-check 零漂移；fuzz 种子 **777333** ×3000（2300 变异体）缺陷 **0/0**。

**挂账**：E29 码不符与 7 项 E0347 格异常（b-4）；J3/J5（jrt）；m2-a/m2-b、m3、m4。b-3 待独立复验。

## b-3 五次复验修复轮（2026-11-03，同报告 §10 复验结论 + P-23 §8.0 第 1 步并入）

**R5-B1（生成物失同步先修）**：提交态门禁 24/29——`builtin_sync`/`grammar_sync` 重跑复位生成物（差异为 §7.4→§7.2 引用与哈希漂移），regress 回 29/29。

**R5-B6+B7+Q5（compat 默认拒绝）**：`compat` 改为肯定式放行表——kind 已知互异即拒 E0345（删三处「kind 不同放行」兜底）；`normalize` 统一展开 `isize`/`usize` 目标别名与用户别名（R5-M5：`[]isize`→`[]i64`/`[]u64` 过、`[]isize`→`[]i32` 拒）；`fn` 位双向收窄 + `T→heap U` 拒（P-22 §4#12，`borrow`/`gc`/`arena` 位归能力域不打）；函数名二元比较拒（R5-B7）；m1：诊断消息显示类型实参与定长数组长度（`B<i64>`、`[3]i64`）。

**R5-B2/B4/B5（统一实例化路径）**：`instantiateSig`——显式实参 > 期望类型 > 实参合一，逐位校验未知名/约束/个数/种类；方法级形参代入校验、关联函数 impl 形参与方法形参合并（`Self` 展开为 `Owner<形参名>` 后合一）、记录变体载荷按属主实参推导（`variantArgs` 接线 `fieldType`）、枚举元组变体字面量按期望拓宽定向；`DeclIndex` 增 `methodImpls` 承载 impl 头形参与约束；`diag` 按 (code,span) 去重（`typeOf` 多路调用不再重复发射）；`B{v:1}`/`D{a:1,b:true}` 跨字段冲突推导被封。

**R5-B3（jrt 消费 typeArgs）**：`emitGenericFnCall`/`emitGenericMethodCall` 调用点按 `e.typeArgs` 显式实参建 `rt.dictOf` 字典直通目标函数，包装层退为降级分派；`sizeof<u8>` 端到端验证字典值正确。

**R5-B8/Q2（for 单绑定注解校验）**：注解与元素类型按 `val` 标注同规则相容校验（E0345）。

**R5-B9/Q3（enumerate 位置）**：`for` 双绑定迭代源之外一律拒绝（本条后由 P-23 E0349 接管）。

**R5-M1**：数组元素内元组字面量按期望类型逐项定向（`assertCompat` 对元组/数组字面量递归下放，定长数组长度校验保留）。

**R5-B10（new heap v 漏检）**：`seq()` 单元素折叠使 `new heap h` 脱糖成裸 `h` 被当合法移出但 jrt 实际 `rt.box` 复制 → DOUBLE_DROP/UAF——desugar 不再折叠 + E0306 扩展到裸 heap 操作数（`return new heap h`/外层 own 位均拦）。

**R5-B11（impl 层约束）**：方法调用点按 impl 头形参位置绑定并校验 impl 约束——`W<S2>.lt` 等越约束调用拒 E0515。

**R5-M4（约束可证非视图）**：`viewParams`——`T: Int`/`TrivialCopy` 等候选集全为 TrivialCopy 成员的形参可证非视图，`Vec<T>`/`heap T` 形参免 E0203；无约束 T 保守仍拒；`classify` 同步把全 TrivialCopy 类型集界形参归 trivial——`T: Int` 区间端点按值复制不再误报 E0211。

**J 系**：**J6** `Vec` 作 `[]T` 传参实参不降级 → DOUBLE_DROP——`demoteSliceArg` 按形参声明类型在调用点降级（`rt.demote` 管 `[N]T`、`rt.asSlice` 管 `Vec` 经 `J` 帮手统一）；**J5** `Vec.push`/`insertVec` 把实参 Loc 存进缓冲单元，语句出口 `<临时>` 释放后迭代读死位置 → 改存 `use(item)` 取值；**J7** 空切片泛型字典按 `rt.index(arg,0)` 猜类型越界 → `J.dictOfElem` 空容器按 hint/未知字典；**J8** `str`/`String`/区间 jrt 迭代——`iterView` 取 str 视图、`len` 按 Unicode 标量数、`index` 返回 `char`（astral 字符正确）。

**P-23 §8.0 第 1 步（内建 `iter fn` 检查器侧）**：next/10 表 4 增 `形态` 列，8 宿主登记 `iterate`（`Vec<T>`/`[]T`/`[N]T`/`Range<T>`/`RangeInclusive<T>`/`String`/`str`/`literal`，`iter` 形态；Range 两宿主拆 `T: Int` 约束、`str`/`String`/`literal` 不提供 `enumerate`）；`builtin_sync` 解析 `形态`→`isIter`、jni 发 `pub iter fn`、删 `iter_elem`（343→351 方法）；`BuiltinSig`/`GenBuiltinMethod` 携 `isIter`；`E0349_ITER_CALL_NOT_VALUE` 登记 next/08（120→121 码）；`decl_check` 七条规则落地——`iterCallInfo` 按接收者类型 × 登记表 `isIter` 判定（不硬编码名）、位置规则（for 迭代源/`|>` 左端外一律 E0349，管道左端报 E0109 deferred）、声明返回顶层元组 ↔ 双绑定配对、`for own` 唯一合法形态 `for own x in own c`（Vec/[N]T 含一层 heap、视图源 E0211、其余 E0345、iter 调用 own 位 E0211）、迭代源 fail-closed（未解析名 E0348、泛型 T 拒 E0345、已知不可迭代 E0345、Range `T: Int` 违 E0515）、`T: Int` 注解穿透 `.iterate()` 驱动区间端点；级联抑制——E0349 已报后绑定 E0311/标注与实参 assertCompat/返回值相容跳过；`gen` 侧 `iterCallSig` 同规判定（`exprDeclType` 补区间/字面量/数组字面量定型 + GroupExpr 剥壳）；ownership_checker `classify` 类型集界全 TrivialCopy 形参归 trivial。

**用例同行**：语料新增 3 条（E0349-N1/N2/P1——绑定位与裸语句/实参位反例 + `v.iterate()`/`(0..3).iterate()`/`v.enumerate()` 正例）；E28 新增 `for/iter_stmt`、`for/enum_single`、`for/dual_iterate`、`for/pipe_iter`、`for/own_vec`、`for/own_one`、`for/own_slice`、`for/own_iter`、`for/own_struct` 格（`for/generic` 按 P-23 Q6 拍板改 `reject`/E0345）；诊断测试计数 120→121、使用名 84→85。

**验证**：`regress` **29/29**；E27 1155 / E28 710 / E29 59 格——异常 **0 / 0 / 7 项已登记**（b-4 域，0 新发现）；E16 420 条 run **358/358** 误报 0、覆盖 **114/114** 码；E15 211 条（D1 20、D3 15）；`tsc` 0 错误、`--catalog` 309/309；fuzz 种子 **90210** ×5000（3879 变异体）与 **424242** ×5000（3919 变异体）缺陷均 **0/0**；运行期探针——`v.iterate()`、`v.enumerate()`、`s.enumerate()`（切片）、`[10,20].enumerate()`、`str/String/literal.iterate()`（标量正确）、`(0..n).iterate()`、`for own x in own v`/`own hv: heap Vec`/`own ha: heap [3]i64`、冻结位 E0202 全通。

**挂账**：同前轮——E29 码不符与 7 项 E0347 格异常（b-4）；J3（jrt）；m2-a/m2-b、m3、m4；R5-M3 生成式验收表未做。b-3 待独立复验。

## b-3 R5-M3 生成式验收轮（2026-11-03，§10.7 第 4 项收口）

**xtype/* 18×18 类型形态交叉表**：18 形态（i64/bool/str/String/S/E1/`Vec<i64>`/`[]i64`/`[3]i64`/`(i64,i64)`/`i64?`/`B<i64>`/`O<i64>`/`fn(i64)->i64`/`heap S`/`heap Vec<i64>`/`i64 ! AnyError`/`Ordering`）两两交叉——A 型值进 W 型位（`fn g(p: W)` + `fn f(q: A) { return g(q) }`）；合法对全集按 core/01 §1.4：同型、str↔String、`Vec<T>`/`[N]T`→`[]T`、`T`→`T?`、`T`→`T ! E`。`i64 ! AnyError` 只在返回位/泛型实参位可表达（`TypeArg = TypeExpr ["!" ErrorSpec]`）——res 行/列改走返回位跨越（`fn f(...) -> i64 ! AnyError { return … }`）；驱动不可合成的 A（`B<i64>`/`O<i64>`/`Ordering`）正例格用字面量实参直通（`B{v:1}`/`O.K(1)`/`Ordering.Less`），反例格仍走形参锁定实际型。共 324 格。

**gencall/* 泛型调用形态 × 错误种类**：7 形态（自由函数 `gf<T>`/方法 `p.m<T>`/泛型 impl 方法级形参 `g.gm<U>`（Gb&lt;T&gt; impl 形参与方法形参分离）/关联函数 `P.nm<T>`/枚举元组变体 `O.K`/枚举记录变体 `OR.R{v:}`/构造头 `B{v:}`）× 7 错误（实参不符/返回不符/推导冲突→E0345、约束违例→E0515、显式实参个数→E0346、显式实参种类→E0345、未知名→E0347）——变体与构造头无显式实参位，arity/kind/unknown 三类不可表达不生成格（40 反例 + 7 正例 = 47 格）。

**交叉表抓到并修掉三处真缺陷**：
- **`T?`→`fn` 位误放行**（R5-M3 新发现）：`compat` 的 `TypeNullable` 分支放行 `want.kind === "TypeFn"`——`i64?` 值直通 `fn(i64)->i64` 形参且 jrt 干净（`xtype/opt_into_fn` 格 accept_clean 现形）——收窄为只放行 `TypeDyn`（可空值进任何非空位必须窄化，`fn` 位同判）。
- **`Vec<T>`→`[]T` 降级误拒回归**：R5-B6 compat 改写丢了 core/01 §1.4 第 2 条的 Vec→切片借用降级（`xtype/Vec_into_slice` 格现形）——`TypeSlice` want 分支补 `TypeName Vec` 按元素不变式比较。
- **`expandTargetAlias` TDZ 崩溃**：`enum Oi<T: Int>` 等声明级约束经 `walkTypes` 调 `satisfiesCandidateSet` 时该 const 尚未初始化（`Cannot access 'expandTargetAlias' before initialization`）——改函数声明提升。

**验证**：`regress` **29/29**；E27 1155 / **E28 1081（+371 格）** / E29 59 格——异常 **0 / 0 / 7 项已登记**（b-4 域不变，0 新发现）、显式跳过 0；E16 420 条 run **358/358**；`tsc` 0 错误、`--catalog` 一致；新格全程不用 known 名单遮蔽——三处缺陷均为矩阵新发现后修复。

**挂账**：E29 码不符 24 项与 7 项 E0347 格异常（b-4 名字解析域）；J3（jrt）；m2-a/m2-b、m3、m4。b-3 待独立复验。
