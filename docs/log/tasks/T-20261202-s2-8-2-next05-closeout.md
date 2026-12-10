# 任务日志：T-20261202-s2-8-2-next05-closeout

- **任务**：`S2.8` 第 2 片 —— `next/05` 四项裁定同批落地（`G-49`～`G-51`）、三处混写块拆分清零与 `E0335` 绕检验证
- **批次**：`B-20261202-s2-8-prep`（第 2 单，依赖 `T-20261202-s2-8-1-audit-next07`，带第 0 步）
- **执行者**：`agy-code`（实施线）
- **日期**：2026-12-03
- **工作分支**：`orch/T-20261202-s2-8-2-next05-closeout`
- **对照基准 `HEAD`**：`6466509f`（基于 `develop` `788c23af`，干净工作树）
- **交接单**：[`docs/handoff/T-20261202-s2-8-2-next05-closeout.md`](../../handoff/T-20261202-s2-8-2-next05-closeout.md)
- **所属计划**：[`docs/plan/archive/s2_8_promotion_plan.md`](../../plan/archive/s2_8_promotion_plan.md) §2.2、§3.2 `S2.8-2`、§4.1（`Q1=A`、`Q2=A`、`Q3=A`、`Q4=A`）
- **规范变更级别**：B 级规范缺陷裁定回填（`G-49`/`G-50`/`G-51` 已于 2026-12-02 由用户拍板，追认现行已验收编译器行为；同批更新 `next/05`、`core/02 §3.5`、`next/08` `E0348` 并跑 `diag-sync` + 补 `spec_corpus/E0348`；**不修改 `next/05` 卷首成熟度与 `next/08` 诊断码状态列**，留 `S2.8-Z` 统一翻转）
- **状态**：🔎 自检通过，待独立验收（实现提交 `7f8cc39a`）

---

## 0. 第 0 步设计卡

### 0.1 基准 `HEAD` 与实测现状（`6466509f`）

1. **四项真值源检查与 `spec_audit.ts` 基线实测**：
   - `diag-check`：通过（`144 码 / 28 别名 / 26 panic 名`）；
   - `grammar-check`、`attr-check`（11 属性）、`builtin-check`（56 类 / 3 错误 / 50 常量 / 352 方法）：全部零漂移通过；
   - `cd compiler && node tools/spec_audit.ts --json`：退出码 `0`，全库 **222 条**（`D1=22, D2=0, D3=21, D3f=33, D4=68, D5=78`）；
   - 其中 `docs/design/specs/next/05_handle_and_runtime_borrow.md` 共 **18 条**：
     - **`D1 = 2`**：`L342`（`core/02 §3.1.5`，深层列表项引用）、`L375`（`core/02 §3.1.6`，深层列表项引用）；已核对 `core/02 §3.1` L199 为第 5 条（独占/共享分流 `E0211`）、L202 为第 6 条（分支汇合 `φ-Join`）；
     - **`D2 = 0`**；
     - **`D3 = 2`**：段#6 `L424`（`@safe` 缺参解析诊断 1 条）、段#7 `L523`（干净解析但语义诊断 10 条：`E0347`×5、`W0201`×3、`E0109`×1、`E0704`×1）；
     - **`D3f = 5`**：段#1 `L157`（`E0347`×1）、段#2 `L247`（解析诊断 2 条：伪签名行）、段#3 `L319`（解析诊断 7 条：顶层 `val` 语句）、段#4 `L361`（`E0347`×6）、段#5 `L406`（`E0347`×3）；
     - **`D4 = 1`**：`L10`（历史史证“句柄/裸指针双表示”，不在 `ZERO_DEBT_DIMS` 硬门禁内，保留）；
     - **`D5 = 8`**：`L5`、`L9`、`L12`、`L16`、`L52`、`L402`、`L549`、`L599`。
   - 另 `docs/design/specs/core/02_ownership_and_borrowing.md` 命中 `D5 = 1`（`L297` `待用户裁定`），随本单 `Q2 = A` 落地一并清零。

2. **核对 `Q1`（`G-49`）与 `Q2`（`G-50`）现行编译器真实 CLI 行为（重大发现：纠正 `E0348` 全名与 `PlaceCall` 语法）**：
   - **`Q1`（`rcheck` 内只读方法调用）**：实测 `val g: borrow S = b.get_s()`（`rcheck(b)` 内）由 `node src/jenny.ts check` 精确单报 **`E0345_TYPE_MISMATCH`**（`绑定初值：S 不能进入 borrow S 位置`），与 `next/05 §5.1` L402 及 `Q1 = A` 100% 一致。
   - **`Q2`（`PlaceCall` 非白名单方法 / 非句柄接收者）**：
     - **注册表全名核实**：`docs/design/specs/next/08_diagnostics_registry.md:129` 与 `compiler/src/verify/decl_check/codes.ts:119` 中 `E0348` 的唯一注册全名是 **`E0348_TYPE_NOT_PROVABLE`**（`next/08` §2/§3 从未登记过 `E0348_INVALID_LVALUE`；若在规范正文写出 `E0348_INVALID_LVALUE`，`diag-check` / `D2` 会直接报错）。`s2_8_promotion_plan.md` §4 `Q2` 与交接单中的 `E0348_INVALID_LVALUE` 为起草笔误。
     - **语法核实**：`PlaceCall` 文法（`compiler/src/frontend/rd_parser.ts:466`）仅认零实参方法调用加 `?`（`.name()?`）。真实 CLI 实测结果：
       - 不带 `?` 的 `h.weak().f = 1` 与 `s.get_mut().f = 1` → 解析层报 **`E0105_JN_PARSE_ERROR`**（`赋值目标必须是标识符 / self / 字段 / 下标 / 前缀 * 解引用链（LValue）`）；
       - 带 `?` 的合法 `PlaceCall` 写法：
         - `h.weak()?.f = 1` → `call_sig.ts:971` 精确单报 **`E0348_TYPE_NOT_PROVABLE`**；
         - `o.is_borrowed()?.f = 1`（已有 `E0348-N26.jn`）→ `call_sig.ts:971` 精确单报 **`E0348_TYPE_NOT_PROVABLE`**；
         - `s.get_mut()?.f = 1`（已有 `E0348-N25.jn`）→ `call_sig.ts:960` 精确单报 **`E0348_TYPE_NOT_PROVABLE`**；
         - `s.foo()?.f = 1` → `call_sig.ts:960` 精确单报 **`E0348_TYPE_NOT_PROVABLE`**；
         - 正例 `o.get_mut()?.v = 9` → **零诊断**；
       - 另核查 `arenaPlaceCallType`（`compiler/src/verify/arena/arena_typing.ts:249–292`）：Arena 指针接收者已走独立分支（`get_mut` 可写合法 / 只读 `E0324` / `arena str` `E0323`、`get` `E0324`、其余方法名 `E0339`），不落入 `E0348`。因此规范表述应精准限定为：**句柄接收者上不返回 guard 的内建方法（`weak`、`is_borrowed`）或非句柄且非 Arena 接收者的方法调用作位置调用前缀（`.name()?`）统一报 `E0348_TYPE_NOT_PROVABLE`**。

3. **逐段核对 `next/05` 全部 8 个代码块并经 `spec_audit.ts --check-file --zero-debt` 预演实测**：
   - 将拟定的全部 8 段（拆块 + 补桩后共 12 个 `jenny` 围栏块 + 1 个 `text` 速览块）合并为临时夹具，运行 `cd compiler && node tools/spec_audit.ts --check-file <tmp.md> --zero-debt`，实测 **`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`，退出码 `0`**。逐段映射如下：

| 原段号与行号 | 原状态 | 拟改动方案 | 预演实测结果 |
| :--- | :--- | :--- | :--- |
| 段#0（L128–L146） | `jenny fragment`（已 0 诊断） | 升格为正式 `jenny`（完全自包含） | 0 诊断 |
| 段#1（L156–L164） | `jenny fragment`（`D3f`: `E0347`×1） | 补 `struct Session { id: i64 }` 桩，升格为正式 `jenny` | 0 诊断 |
| 段#2（L246–L254） | `jenny fragment`（`D3f`: 解析错 2） | 改为 `text` 块（`HandleError` 与 `h.get()`/`h.get_mut()` API 签名速览） | 跳过代码检查，0 诊断 |
| 段#3（L318–L332） | `jenny fragment` 混写块 #1（`D3f`: 解析错 7） | 拆为 4 块并包入函数体：① 正例 `jenny`（`dynamic_index_ok`，`mut v: Vec<handle(own) T>` + `v[i].get()?` + `v.clear()`）；② `jenny expect=E0202`（`overwrite_locked` 覆写被锁路径）；③ `jenny expect=E0202`（`move_locked_prefix` 移走持有前缀）；④ `jenny expect=E0202`（`escape` 局部主柄 guard 经 `return` 逃出） | 4 块均 0 违例 |
| 段#4（L360–L370） | `jenny fragment`（`D3f`: `E0347`×6） | 补 `Session`/`Quota`/`DbError`/`load_quota` 最小桩声明，升格为正式 `jenny` | 0 诊断 |
| 段#5（L405–L412） | `jenny fragment`（`D3f`: `E0347`×3） | 补 `Session`/`print` 最小桩声明，升格为正式 `jenny` | 0 诊断 |
| 段#6（L423–L433） | `jenny` 混写块 #2（`D3`: 解析错 1） | 补 `struct Session { id: i64 }` 并拆为 2 块：① `jenny` 正例 `checkout_ok`；② `jenny expect=E0112,W0201` 反例 `checkout_bad`（空 `@safe` 既报 `E0112` 又未消除 `W0201_GUARD_ESCAPE`） | 2 块均 0 违例 |
| 段#7（L522–L534） | `jenny` 混写块 #3（`D3`: 语义错 10） | 拆为 2 块：① `jenny skip=m6`（`async fn leak`，零解析错且命中 `E0109`）；② `jenny expect=E0704`（补 `struct Session { id: i64 }` + `static SESSION: handle Session = null`） | 2 块均 0 违例 |

4. **`E0335` 绕检 `jrt` 实测与 `corpus.ts` `MEMORY_CODES` 评估**：
   - **绕检实测（`6466509f` 经 `parseSource → checkModule/featureGate` 前置确认 + `load/driveRet` 默认/严格双模式）**：
     1. **`gc` 强环持有 `borrow S`（`W7 S6` / `RISK-1` 跨存储借用环）**：静态精确单报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`；`jrt` 默认模式（`strict=false`）产出 **`leak`**（`[LEAK] hobj S ... 结束时仍存活`）并记 **2 条** `HANDLE_DESTROY_WITH_LIVE_GUARD`（函数出口主柄析构进 `Deferred` + 域结束第 2 步句柄表 `Destroying` 跳过计数非零表项）；`jrt` 严格模式（`strict=true`）触发可恢复故障升格 **`FAULT_DURING_TEARDOWN`**（原故障 `HANDLE_DESTROY_WITH_LIVE_GUARD`）。
     2. **句柄载荷顺序依赖链（`27/D-1`：`o` 先分配、`h: handle(own) Box { g: borrow S }` 后分配，由 `gc` 持有至域结束；`g` 经弱柄 `o.weak().get()?` 取以隔离 `E0202`）**：静态精确单报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`；`jrt` 默认模式产出 **`leak`**（`[LEAK] hobj S ... 结束时仍存活`）并记 1 条 `HANDLE_DESTROY_WITH_LIVE_GUARD`；`jrt` 严格模式直接抛可恢复故障 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**（`@<endGcDomain>`）。
     3. **句柄载荷存 `borrow S` 反序析构（`var box_h: handle(own)? Box = null` 先声明于 `o`，退出时 `o` 先析构）**：静态精确单报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`；`jrt` 默认模式记 1 条 `HANDLE_DESTROY_WITH_LIVE_GUARD` 轻微事件；严格模式直接抛故障 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**。
     4. **`TreeOnly` 擦除为 `heap dyn` 晚于主柄析构（`g` 经弱柄 `o.weak().get()?` 取）**：静态精确单报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`；`jrt` 默认模式记 1 条 `HANDLE_DESTROY_WITH_LIVE_GUARD`；严格模式直接抛故障 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**。
     5. **`rcheck` 产出的 `borrow S` 塞入 `handle(own)` / `gc` 载荷逃出围栏**：静态均含 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`（及 `E0227_RCHECK_GUARD_ESCAPES_FENCE`）；`jrt` 默认与严格模式均确定性触发 **`violation`**（`[FENCE_ESCAPE]`）。
     6. **近邻正例（`handle(own)` 载荷与 `gc` 宿主改存弱柄 `handle S`，用时再 `.get()?`）**：静态零诊断；`jrt` 默认与严格模式均 **`pass`**、`minor === 0`、返回可区分值 **`"42"`**（`21 + 21`）。
   - **`MEMORY_CODES` 评估（`compiler/src/backend/js/corpus.ts:167`）**：
     - 全量模拟将 `"E0335"` 加入 `MEMORY_CODES` 后扫描 `specCorpus() + corpus35() + seed10()` 全部 40 个 `E0335` 相关单元（含 `A10-N1`）：结果 **`suspectedFalseReject = 30`**、`rejectedUnverified = 7`、`acceptedClean = 3`、`rejectedBad = 0`！
     - 原因：`E0335` 拦截的是结构良构性与域结束拆除顺序/跨存储环不变式（`RISK-1`），绝大多数静态类型位置反例（如 `fn f(x: handle Box) {}` 或无环局部对象）在普通函数退出时并不会立即触发 UAF/LEAK，只有构造出上述反序/跨存储环/围栏逃逸场景时才会暴露运行期违例或泄漏。
     - **评估结论**：**不将 `"E0335"` 纳入 `corpus.ts` `MEMORY_CODES`**，改由 `s2_8_bypass_tests.ts` 的专门场景精确覆盖 `E0335` 运行期后果。

---

### 0.2 触点扫描与全仓核查（确认零平行状态表）

实际检索目录与命令：
- 规范与台账：`docs/design/specs/next/05_handle_and_runtime_borrow.md`、`docs/design/specs/core/02_ownership_and_borrowing.md`、`docs/design/specs/next/08_diagnostics_registry.md`、`docs/design/specs/tests/defect_ledger.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/spec_gap_ledger.md`。
  - 检索正则：`D5` `/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定/`；陈旧词 `/MVP 准出前|全卷草案|不放开门禁|W0204|deferred|只读方法|原待拍板|逃逸警告码编号|禁 fallback|从未写入给出警告/`；`PlaceCall` 与 `E0348` `/PlaceCall|E0348|INVALID_LVALUE/`。
- 编译器与测试：`compiler/src/`、`compiler/tools/`、`compiler/tests/`。
  - `grep -rn "PlaceCall\|E0348" compiler/src/`、`grep -rn "MEMORY_CODES" compiler/`、`grep -rn "ZERO_DEBT_VOLUMES" compiler/`、`grep -rn "HANDLE_DESTROY_WITH_LIVE_GUARD" compiler/`。
- **确认零平行状态表 / 零模块级可变状态新增**：本单不改动任何前端检查器源码、不新增任何缓存或状态表（`E37` `state_guard.ts` 零增量）。

| 文件 | 角色与改动概要 |
| :--- | :--- |
| [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) | 落地 `Q1=A`/`Q2=A`/`Q3=A`/`Q4=A`；清理全部 10 处类 ① 旧标 + 2 处 `D1` 深层引用 + 8 处 `D5`；拆分段#3/#6/#7 三处混写块并完成全部 8 段清零（`D1=D2=D3=D3f=D5=0`）；保持卷首成熟度为“候选（同步条款已闭环，待 `S2.8-Z` 正式升格现行）”。 |
| [`docs/design/specs/core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) | §3.5 L297 落地 `Q2=A`（删“待用户裁定”，明确句柄上不返回 guard 的内建方法 `weak`/`is_borrowed` 与非句柄且非 Arena 接收者作位置调用前缀 `.name()?` 统一报 `E0348_TYPE_NOT_PROVABLE`；`core/02` `D5` 清零）。 |
| [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) | L129 `E0348`（全名保持 `E0348_TYPE_NOT_PROVABLE`）定义处补 `core/02 §3.5`，判定列补入非白名单 `PlaceCall` 位置调用前缀触发条件；**不改任何码的状态列**。 |
| [`compiler/src/diagnostics/registry.gen.ts`](../../../compiler/src/diagnostics/registry.gen.ts) | 运行 `cd compiler && node src/jenny.ts diag-sync` 同步（如内容无变化保持零变更，禁止手改；`diag-check` 验证通过）。 |
| [`compiler/tests/spec_corpus/E0348/`](../../../compiler/tests/spec_corpus/E0348/) | 更新 `E0348-N25.jn`、`E0348-N26.jn` 头部注释去掉“登记待用户裁定”；新增 `E0348-N27.jn`（`o.weak()?.v = 3`）、`E0348-N28.jn`（`s.foo()?.v = 3`）及近邻正例 `E0348-P5.jn`（`o.get_mut()?.v = 9` 且 `go()` 返回 `9`）。 |
| [`compiler/tools/spec_audit.ts`](../../../compiler/tools/spec_audit.ts) | `ZERO_DEBT_VOLUMES` 追加 `"docs/design/specs/next/05_handle_and_runtime_borrow.md"`。 |
| [`compiler/tests/surface/spec_audit_tests.ts`](../../../compiler/tests/surface/spec_audit_tests.ts) | 真实仓库零债自检用例补充断言 `next/05` 受控五维全 `0`（与 `next/07` 并列）。 |
| [`compiler/tests/runtime/s2_8_bypass_tests.ts`](../../../compiler/tests/runtime/s2_8_bypass_tests.ts) | 追加 `E0335` 绕检运行期后果验证（5 类绕检反例，覆盖默认/严格双模式 `leak` / `HANDLE_DESTROY_WITH_LIVE_GUARD` / `FAULT_DURING_TEARDOWN` / `FENCE_ESCAPE`）与 1 条近邻合法正例（静态零诊断 + `jrt` 返回 `42`）。 |
| [`docs/design/specs/tests/defect_ledger.md`](../../design/specs/tests/defect_ledger.md) | §D `RISK-1`（L521）状态由 `风险` 更新为 `已修`，与 `next/05` 附录 A L570 同步。 |
| [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) | `G-49`、`G-50`、`G-51` 状态改为“已修，待验收”（记 2026-12-02 拍板与落点）；`G-05` 追加 `S2.8-2` `next/05` 清零进展注记（仍待落地至 `S2.8-4` 关闭）。 |
| [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) | §1 同步 `E2`、`E15`、`E16`、`E20` 提交态实测基线。 |

---

### 0.3 改什么 / 不改什么

#### 改什么（含 `next/05` 逐行清理清单）

1. **`docs/design/specs/next/05_handle_and_runtime_borrow.md` 逐行清理清单**（检索文件：`docs/design/specs/next/05_handle_and_runtime_borrow.md`；检索正则见 §0.2）：
   - **L3**：成熟度保留“候选”，改注为 `候选（同步条款已闭环，待 S2.8-Z 正式升格现行；2026-10-25 附录 A 全部拍板、07 号增量推演 0 🔴 后由草案升级；目录不代表成熟度，汇总见[总索引](../README.md) §2）`；
   - **L4**（类 ① #1）：删除“**MVP 准出前编译器不实现本卷任何特性。**”，改为注明同步条款已随 `S2.2-1`～`S2.2-3` 与 `D301` 放开门禁并落地实现；
   - **L5**（类 ① #2，`D5`）：删除“**全卷草案**”、“不是实现依据”、“`【待拍板】`（🔬）”及“升现行前须完成全量纸面推演”陈旧注记，写明阶段 3 推演（04/07 号、W2/W6/W7、K0 公理化）与 `S2.2` 实现均已闭环、仅待 `S2.8-Z` 正式升格现行，保留 L2 目标值（待实测）纪律；
   - **L9**（类 ① #3，`D5`）：将 `第 8 条（Handle 裁定点待拍板登记）` 改为 `第 8 条（Handle 裁定记录，已关闭）`；
   - **L12**（类 ① #4，`D5`）：删去残留 `🔬` 与“本卷在此之前仅为评审与推演对象”，改写为回归前置条件均已随 2026-10-25 拍板、B6c 公理化与 `S2.2` 落地完成；
   - **L16**（`Q1=A`、`Q2=A`、`D5`）：删去末尾“仍然失败关闭、规范没有给诊断码的两处写法见 core/02 §3.5 末段与 §5.1 第 2 条的‘待裁定’。”，改为记录 2026-12-02 拍板落地：`Q1=A`（`G-49`：`rcheck` 隐式取读 guard 限下标与字段路径）、`Q2=A`（`G-50`：非白名单 `PlaceCall` 左值前缀统一报 `E0348_TYPE_NOT_PROVABLE`）；
   - **L18**（类 ① #5）：删去与 L16 矛盾的“**本次只改规范，不放开门禁**：`handle`、`borrow` 现行仍报 `E0109`”，保留 P-20 合入记录与成熟度说明；
   - **L52**（类 ① #6，`D5`）：小节标题 `### 0.2 待拍板裁定` 改为 `### 0.2 历史裁定收口`；
   - **L128–L146**（段#0）：`jenny fragment` 升格为 `jenny`；
   - **L156–L164**（段#1）：补 `struct Session { id: i64 }` 桩并升格为 `jenny`；
   - **L246–L254**（段#2）：`jenny fragment` 改为 `text`；
   - **L318–L332**（段#3 混写块 #1）：拆为 1 个 `jenny` 正例块 + 3 个独立 `jenny expect=E0202` 反例块，均包入函数体与最小桩；
   - **L342**（`D1` #1）：`core/02 §3.1.5` 改为 `core/02 §3.1 第 5 条`；
   - **L344**（`Q3=A` / `G-51`）：删去末尾“只读借入写 guard 而从未写入给出警告（建议改为 `borrow T` 或调整参数模式），警告码随 vNext 警告码族编号定。”；
   - **L360–L370**（段#4）：补 `Session`/`Quota`/`DbError`/`load_quota` 最小桩并升格为 `jenny`；
   - **L375**（`D1` #2）：`core/02 §3.1.6` 改为 `core/02 §3.1 第 6 条`；
   - **L393**（类 ① #7）：将“逃逸警告码编号随规范修订定”改为“逃逸警告码已定为 `W0201_GUARD_ESCAPE`（2026-10-28 B6c 落地）”；
   - **L399**（类 ① #8）：将 `文法 RcheckStmt（next/00 附录 A，deferred）` 改为 `文法 RcheckStmt（next/00 附录 A，已随 S2.2-1 / S2.2-2 放开门禁并落地）`；
   - **L401–L402**（`Q1=A` / `G-49`、`D5`）：L401 删去“与只读方法调用”，L402 删去“待用户裁定”残句并合并清晰表述：对清单内对象的**下标与字段访问路径**（`v[i]`、`v.f`、`v.f[i].g`）进入 `borrow T` 绑定位置时产生运行期读借用；清单对象上的只读方法调用不自动包装为 guard，传入 `borrow T` 位按普通类型兼容判定报 `E0345`；
   - **L405–L412**（段#5）：补 `Session`/`print` 最小桩并升格为 `jenny`；
   - **L420**（类 ① #9）：可消除警告封闭集合删去已随 `P-35` 退役的 `W0204`，改为 `W0201` / `W0306`；将“语句级随 `S2.3` 放开”改为“语句级已随 `S2.3` 放开”；
   - **L421**（`Q4=A` / `G-51`）：删去“；另设禁 fallback 标注供性能关键区强制静态（与 `uncheck` 反向对偶，方案 §8.3 刹车）”；
   - **L423–L433**（段#6 混写块 #2）：补 `struct Session { id: i64 }` 并拆为 `jenny` 正例块 `checkout_ok` 与 `jenny expect=E0112,W0201` 反例块 `checkout_bad`；
   - **L522–L534**（段#7 混写块 #3）：拆为 `jenny skip=m6`（`async fn leak`）与 `jenny expect=E0704`（补 `struct Session { id: i64 }` + `static SESSION: handle Session = null`）；
   - **L549**（类 ① #10a，`D5`）：标题 `## 附录 A：拍板记录（2026-10-25，原待拍板清单）` 改为 `## 附录 A：拍板记录（2026-10-25）`；
   - **L599**（类 ① #10b，`D5`）：将“（纸面推演，全部建议待拍板）”改为“（纸面推演，全部建议已于 2026-10-25 拍板并落地）”。
2. **`docs/design/specs/core/02_ownership_and_borrowing.md` §3.5 L297（`Q2=A` / `G-50`）**：
   - 将末尾“**待用户裁定：** 句柄上不返回 guard 的内建方法（`weak`、`is_borrowed`）与非句柄接收者作位置调用前缀，规范只说‘仅内建白名单’、没有给诊断码，检查器暂时失败关闭（`E0348`）。”改为正式规范条款：句柄上不返回 guard 的内建方法（`weak`、`is_borrowed`）或非句柄且非 Arena 接收者的方法调用作位置调用前缀（`.name()?`，如 `h.weak()?.f = v`、`h.is_borrowed()?.f = v`、`s.get_mut()?.f = v`、`s.foo()?.f = v`）统一报 **`E0348_TYPE_NOT_PROVABLE`**（不带 `?` 的 `h.weak().f = v` / `s.foo().f = v` 在文法层报 `E0105`；Arena 指针上非白名单位置调用 `p.get()?.f = v` 报 `E0324`、其余方法报 `E0339`）。
3. **`docs/design/specs/next/08_diagnostics_registry.md` L129 + `diag-sync`**：
   - 保持 `E0348` 唯一全名 `E0348_TYPE_NOT_PROVABLE` 与状态 `现行` 不变；
   - 定义处补为 `core/01 §1.4、core/02 §3.5`；
   - 判定列追加：`亦覆盖非 PlaceCall 白名单的内建方法（句柄上的 weak / is_borrowed）或非句柄且非 Arena 接收者的方法调用作位置调用左值前缀（.name()?，如 h.weak()?.f = v、s.foo()?.f = v，G-50，2026-12-02 拍板）。`；
   - 运行 `cd compiler && node src/jenny.ts diag-sync` 并验证四项 `*-check` 全部零漂移。
4. **`compiler/tests/spec_corpus/E0348/`**：
   - 更新 `E0348-N25.jn` 与 `E0348-N26.jn` 头部注释（去掉“登记待用户裁定”，标明 `G-50` 2026-12-02 拍板）；
   - 新增独立单分支语料：`E0348-N27.jn`（`o.weak()?.v = 3`，句柄 `weak()` 非白名单内建方法）、`E0348-N28.jn`（`s.foo()?.v = 3`，非句柄/非 Arena 普通结构体自定义方法）与近邻合法正例 `E0348-P5.jn`（`o.get_mut()?.v = 9`，含非泛型入口 `go()` 实跑返回 `9`）。
5. **`compiler/tools/spec_audit.ts` + `compiler/tests/surface/spec_audit_tests.ts`**：
   - `ZERO_DEBT_VOLUMES` 追加 `"docs/design/specs/next/05_handle_and_runtime_borrow.md"`；
   - `spec_audit_tests.ts` 真实仓库自检用例补充断言 `next/05` 受控五维全 `0`。
6. **`compiler/tests/runtime/s2_8_bypass_tests.ts`**：
   - 追加 `E0335` 绕检运行期后果验证组（§0.1 #4 所列 5 类绕检反例 + 1 条近邻合法正例），全部遵循“静态前置校验 + `jrt` 默认/严格双模式断言”口径。
7. **`docs/design/specs/tests/defect_ledger.md`、`docs/ledger/spec_gap_ledger.md`、`docs/design/specs/tests/regression_catalog.md`**：
   - 按 §0.2 表更新 `RISK-1`、`G-49`～`G-51`、`G-05` 及 §1 基线数字（仅填提交态实测值）。

#### 不改什么

- 不修改任何编译器语义检查器代码（含 `compiler/src/verify/decl_check/call_sig.ts`、`src/verify/`、`src/sema/`、`src/resolve/`、`src/backend/js/gen.ts`、`runtime/jrt.ts`）；
- 不修改 `compiler/src/backend/js/corpus.ts` 的 `MEMORY_CODES`（已实测将 `"E0335"` 纳入会造成 30 条既有静态语料误判 `suspectedFalseReject`）；
- 不提前翻转 `next/05` 卷首成熟度为“现行”，不翻转 `next/08` 中 `E0227`/`E0326`/`E0335`/`W0201`/`W0308` 及运行期故障状态列，不修改 `docs/design/specs/README.md`（统一留 `S2.8-Z`）；
- 不修改 `next/04`、`next/03`、`next/07`、`core/00`、`core/05`、`next/00`；
- 不新增不存在的诊断码全名 `E0348_INVALID_LVALUE`。

---

### 0.4 必做失败关闭防线清单（Fail-Closed Checklist）

按规范真值源同步、审计消费点、语料校验与运行期绕检消费点系统清点：

| 编号 | 触点 / 消费点 | 失败关闭动作（不静默放行） |
| :---: | :--- | :--- |
| **FC-1** | `next/08` 真值源 → `diag-sync` / `diag-check`（`D2`） | `next/05`、`core/02`、`next/08` 与 `spec_corpus/E0348/` 引用 `E0348` 全名必须为注册表唯一合法全名 `E0348_TYPE_NOT_PROVABLE`（严禁出现未登记名 `E0348_INVALID_LVALUE`），由 `diag-check` 与 `spec_audit` `D2` 强约束；四个 `*-check` 全部零漂移。 |
| **FC-2** | `spec_audit.ts:d1`（交叉引用） | `next/05` 全部卷限定引用（含 L342 `core/02 §3.1 第 5 条`、L375 `core/02 §3.1 第 6 条`）与相对链接必须 `D1 = 0`，不留深层列表项引用或死链。 |
| **FC-3** | `spec_audit.ts:d3`（示例拆块与断言） | `next/05` 全部 12 个 `jenny` 代码块严格按正例（零诊断）、反例（`expect=` 精确集合匹配，含段#6 `expect=E0112,W0201` 防静默漏检 `W0201`）、M6 异步块（`skip=m6` 零解析错且必命中 `E0109`）校验；`D3 = 0, D3f = 0`，不留任何 `jenny fragment` 规避检查。 |
| **FC-4** | `spec_audit.ts:d5`（扩口未决扫描） | `next/05` 全文与 `core/02` §3.5 L297 对 `/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定/` 命中数为 `0`，消除所有旧未决残句。 |
| **FC-5** | `spec_audit.ts:ZERO_DEBT_VOLUMES` 硬门禁 + `spec_audit_tests.ts` | `docs/design/specs/next/05_handle_and_runtime_borrow.md` 纳入 `ZERO_DEBT_VOLUMES`，无参/`--json` 入口对 `D1/D2/D3/D3f/D5` 任一 > 0 必以退出码 `1` 失败关闭；`spec_audit_tests.ts` 同步断言 `next/05` 五维全 `0`。 |
| **FC-6** | `spec_corpus/E0348/`（`E16` 语料单分支隔离） | 非白名单句柄内建方法（`E0348-N26` `is_borrowed`、`E0348-N27` `weak`）与非句柄/非 Arena 接收者（`E0348-N25` `s.get_mut()?`、`E0348-N28` `s.foo()?`）一分支一文件独立断言 `expect: E0348`；配近邻正例 `E0348-P5`（合法 `h.get_mut()?.v = 9` 真跑验证）。 |
| **FC-7** | `s2_8_bypass_tests.ts`（`E0335` 绕检双前置防线） | ① 每条 `E0335` 绕检反例先跑 `checkCodes` 断言静态确报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`（其中前 4 类严格断言不含其他静态错误，证明是 `E0335` 独立挡住）；② 再绕检入 `jrt` 按默认/严格双模式分别断言确定性 `leak`（`[LEAK] hobj S`）、`HANDLE_DESTROY_WITH_LIVE_GUARD`（轻微事件/故障）、`FAULT_DURING_TEARDOWN` 或 `[FENCE_ESCAPE]`；③ 近邻正例内置 `checkCodes === []` 零诊断前置校验 + `jrt` 双模式 `pass`、`minor === 0` 且返回可区分实值 `"42"`。 |

---

### 0.5 探针维度与撤回变异计划（实施期 G2 / G4 执行）

1. **`spec_corpus/E0348`（`E16`）维度**：
   - `E0348-N25`（非句柄 `s.get_mut()?.v = 3`）、`E0348-N26`（句柄 `o.is_borrowed()?.v = 3`）、`E0348-N27`（句柄 `o.weak()?.v = 3`）、`E0348-N28`（非句柄自定义方法 `s.foo()?.v = 3`）、`E0348-P5`（近邻合法正例 `o.get_mut()?.v = 9`，`jrt` 真跑）。
2. **`s2_8_bypass_tests.ts`（`E20`）`E0335` 绕检维度**：
   - 维度 1：`gc` 强环持有 `borrow S`（`W7 S6`）→ 默认模式 `leak [LEAK] hobj S` + `minor=2 (HANDLE_DESTROY_WITH_LIVE_GUARD)`，严格模式 `FAULT_DURING_TEARDOWN`（含 `HANDLE_DESTROY_WITH_LIVE_GUARD`）；
   - 维度 2：`handle(own)` 顺序依赖链（`27/D-1`，弱柄取 guard 消除 `E0202`）→ 默认模式 `leak [LEAK] hobj S` + `minor=1 (HANDLE_DESTROY_WITH_LIVE_GUARD)`，严格模式 `fault=HANDLE_DESTROY_WITH_LIVE_GUARD`；
   - 维度 3：`handle(own)` 载荷存 `borrow S` 反序析构 → 默认模式 `minor=1 (HANDLE_DESTROY_WITH_LIVE_GUARD)`，严格模式 `fault=HANDLE_DESTROY_WITH_LIVE_GUARD`；
   - 维度 4：`heap dyn` 擦除存 `borrow S` 反序析构（弱柄取 guard）→ 默认模式 `minor=1 (HANDLE_DESTROY_WITH_LIVE_GUARD)`，严格模式 `fault=HANDLE_DESTROY_WITH_LIVE_GUARD`；
   - 维度 5：`rcheck` 产出的 `borrow S` 塞入 `handle(own)` 与 `gc` 载荷逃出围栏 → 双模式均触发 `violation [FENCE_ESCAPE]`；
   - 维度 6：近邻正例（`handle(own)` 与 `gc` 改存弱柄 `handle S`）→ 静态零诊断 + `jrt` 双模式 `pass`、`minor=0`、返回值 `"42"`。
3. **撤回变异（导出副本上做，每刀必红）**：
   - **M1**：在导出副本将 `next/05` 某负例块改错 `expect=` 码（如把 `E0704` 改为 `E0345`），以及恢复 `待用户裁定` 字样，确认 `node tools/spec_audit.ts` 返回退出码 `1`（`E15` 变红）；
   - **M2**：在导出副本撤回 `s2_8_bypass_tests.ts` 中 `E0335` 绕检违例/泄漏断言（或把 `E0335` 反例替换为合法弱柄 `handle S` 使其不触发 `HANDLE_DESTROY_WITH_LIVE_GUARD` / `leak`），确认 `E20` 变红。

---

### 0.6 影响面预测（`impact-predict`）

本单不修改任何编译器前端检查器代码；对既有语料仅更新 `E0348-N25.jn`/`E0348-N26.jn` 注释并新增 `E0348-N27.jn`/`E0348-N28.jn`/`E0348-P5.jn`，既有语料诊断无任何变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`Q2=A`（`G-50`）中 `E0348` 全名与 `PlaceCall` 语法纠偏**：交接单与 `s2_8_promotion_plan.md` §4 `Q2` 将 `E0348` 全名误写为不存在的 `E0348_INVALID_LVALUE`，并将示例漏写 `?`（写成 `h.weak().f = v` / `s.foo().f = v`）。经核实 `next/08` L129 注册表唯一全名为 **`E0348_TYPE_NOT_PROVABLE`**，`call_sig.ts:960/971` 对带 `?` 的合法 `PlaceCall`（`h.weak()?.f = 1`、`o.is_borrowed()?.f = 1`、`s.get_mut()?.f = 1`、`s.foo()?.f = 1`）精确报 **`E0348_TYPE_NOT_PROVABLE`**（不带 `?` 在语法层报 `E0105`；Arena 接收者由 `arenaPlaceCallType` 独立报 `E0323`/`E0324`/`E0339`）。依据用户 `Q2=A`（追认现行 `E0348`、不改编译器）与铁律 2（单一真值源），本单在 `next/05`、`core/02 §3.5`、`next/08`、`spec_gap_ledger.md` 与 `spec_corpus/E0348` 中统一使用合法全名 **`E0348_TYPE_NOT_PROVABLE`** 及 `.name()?` 语法，请核对线确认。
2. **`next/05` 段#6 反例块 `checkout_bad` 标 `expect=E0112,W0201`**：按 `spec_audit.ts:213`（`E0112` 为非阻断解析码，不短路语义检查），空 `@safe` 标注的 `checkout_bad` 实测同时报 `E0112_UNKNOWN_ATTRIBUTE` 与 `W0201_GUARD_ESCAPE`（恰恰证明空标注既报错又未消警）。拟将该拆出块标注为 ```` ```jenny expect=E0112,W0201 ````，请核对线确认。
3. **`E0335` 不纳入 `compiler/src/backend/js/corpus.ts` `MEMORY_CODES`**：全量实测将 `"E0335"` 加入 `MEMORY_CODES` 会在 40 个 `E0335` 相关语料中产出 30 条 `suspectedFalseReject`（静态结构反例在简单函数下不触发即时违例）。拟保持 `MEMORY_CODES` 不变，`E0335` 运行期后果完全由 `s2_8_bypass_tests.ts` 专门场景验证，请核对线确认。
4. **不修改 `call_sig.ts:960/971` 既有诊断文案**：`call_sig.ts:960/971` 的报错文本仍含“规范未规定其余写法的诊断码，检查器失败关闭”。因交接单 §2 明确“不改编译器语义检查代码”，本单不触碰 `call_sig.ts`，仅在下方“需留意事项”告知留待后续顺手刷新文案，请核对线确认。

---

## 需留意事项（告知）

1. **交接单/计划 `E0348` 全名与 `PlaceCall` 语法笔误纠偏**：`docs/plan/archive/s2_8_promotion_plan.md` §4 `Q2`、`docs/ledger/spec_gap_ledger.md` `G-50` 与交接单将 `E0348` 误记为未登记全名 `E0348_INVALID_LVALUE` 且 `PlaceCall` 样例漏写 `?`；现行注册表（`next/08` L129）与编译器实际发出的是 `E0348_TYPE_NOT_PROVABLE`，且仅 `.name()?` 走 `PlaceCall`（无 `?` 报 `E0105`）。本单按真值源与核对补充 #1 落地 `E0348_TYPE_NOT_PROVABLE` 与 `.name()?` 形态，并在 `G-50` 台账格内注明拍板原文差异，不修改 `s2_8_promotion_plan.md` 历史拍板文本。
2. **`MEMORY_CODES` 评估结论**：经全量语料实测（40 条 `E0335` 语料中 30 条将落入 `suspectedFalseReject`），`E0335` 不适合纳入 `compiler/src/backend/js/corpus.ts` 的 `MEMORY_CODES`，保留于 `s2_8_bypass_tests.ts` 专项验证（核对补充 #3 同意）。
3. **`call_sig.ts:960/971` 历史文案残留**：本单严守“不改编译器语义检查代码”边界，未改动 `call_sig.ts:960/971` 中仍含“规范未规定其余写法的诊断码”的提示文案，已按核对补充 #4 同步登记在 `spec_gap_ledger.md` `G-50` 格中，退役时机为下次触碰 `call_sig.ts` 时顺手改为引用 `core/02 §3.5`。
4. **新登记规范缺口台账 `G-53`（Arena `p.get()?.f = v` 诊断码不一致）**：按核对补充 #5 实测，`p.get()?.f = 1`（`p: arena(mut) S` 与 `p: arena S`）在现行编译器 `compiler/src/verify/arena/arena_typing.ts:277–286`（`arenaPlaceCallType`）均报 `E0324_ARENA_WRITE_THROUGH_READONLY`，与 `core/02 §3.5` L297“经 `get()` 的只读借用不形成可写位置（`E0106`）”存在不一致（另 `arena` 非 `get_mut`/`get` 方法报 `E0339`、`arena str` 调 `.get_mut()?` 报 `E0323`）。已通过 `node tools/ledger_seq.ts alloc G 1 --task T-20261202-s2-8-2-next05-closeout` 领号登记为 **`G-53`** 交用户裁定，本单不解决。

## 流程摩擦

无。

---

## 1. 做了什么（含第 0 步核对补充全部 7 条落实）

1. **`Q1=A`～`Q4=A` 裁定同批落地与 `next/05` 全量清理拆块（根本）**：
   - [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)：
     - 落实 `Q1=A`（`G-49`）：§5.1 第 2 条与卷首 L16 删去“`rcheck` 内只读方法调用”表述，明确隐式取读 guard 仅限清单对象的下标与字段访问路径，只读方法调用落入普通类型兼容判定报 `E0345`；
     - 落实 `Q2=A`（`G-50`）：卷首 L16 按核对补充 #1 写明非白名单 `PlaceCall` 左值前缀统一报 `E0348_TYPE_NOT_PROVABLE`；
     - 落实 `Q3=A`、`Q4=A`（`G-51`）：删去 §4.1 未编号的“只读借入写 guard 从未写入给出警告”承诺，撤出 §5.2 无设计的“另设禁 fallback 标注”语句；
     - 清理全部 10 处类 ① 旧标（L4–5、L9、L12 第 ③ 项按核对补充 #6 写“随 `S2.8-Z` 升格现行时收口”、L18 按核对补充 #6 改为历史口吻保留完整 P-20 记录、L52、L393、L399、L420 删去已退役 `W0204`、L549、L599）与 2 处 `D1` 深层列表项引用（L342 改 `core/02 §3.1 第 5 条`、L375 改 `core/02 §3.1 第 6 条`）；卷首成熟度保持“候选”；
     - 全部 8 个代码块清零：段#0 升格正式 `jenny`；段#1/#4/#5 补最小桩升格 `jenny`；段#2 伪签名改为 `text`；段#3 混写块拆为 1 个 `jenny` 正例 + 3 个独立 `jenny expect=E0202` 反例并包入函数体；段#6 混写块补桩拆为 `jenny` 正例 `checkout_ok` + `jenny expect=E0112,W0201` 反例 `checkout_bad`（按核对补充 #2 行内注释同步写明“报 `E0112`，且 `W0201` 不被消除”）；段#7 混写块拆为 `jenny skip=m6`（`async fn leak`）+ `jenny expect=E0704`（补桩 `static SESSION: handle Session = null`）。
   - [`docs/design/specs/core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)：§3.5 L297 严格按核对补充 #5 措辞边界，仅将末尾“待用户裁定”替换为 `Q2=A` 正式条款（报 `E0348_TYPE_NOT_PROVABLE`，`.name()?` 形态，括注无 `?` 按 `next/00` 附录 A 报 `E0105`），不写入超出 `Q2` 范围的 Arena 接收者分流码。
   - [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)：L129 `E0348` 维持唯一全名 `E0348_TYPE_NOT_PROVABLE` 与状态 `现行` 不变，定义处补 `core/02 §3.5`，判定列补非白名单 `PlaceCall` 左值前缀条款；运行 `node src/jenny.ts diag-sync` 幂等，四项 `*-check` 全部零漂移。
   - [`compiler/tests/spec_corpus/E0348/`](../../../compiler/tests/spec_corpus/E0348/)：刷新 `E0348-N25.jn`/`E0348-N26.jn` 头部注释，新增单分支语料 `E0348-N27.jn`（`o.weak()?.v = 3`）、`E0348-N28.jn`（`s.foo()?.v = 3`）及近邻合法正例 `E0348-P5.jn`（`o.get_mut()?.v = 9` 真跑断言 `r == 9`）。
2. **`spec_audit` 硬门禁纳管与 `E0335` 绕检测试（根本）**：
   - [`compiler/tools/spec_audit.ts`](../../../compiler/tools/spec_audit.ts)（L32）：`ZERO_DEBT_VOLUMES` 追加 `"docs/design/specs/next/05_handle_and_runtime_borrow.md"`。
   - [`compiler/tests/surface/spec_audit_tests.ts`](../../../compiler/tests/surface/spec_audit_tests.ts)（L251–264）：真实仓库零债自检用例同步断言 `next/05` 受控五维全 `0`。
   - [`compiler/tests/runtime/s2_8_bypass_tests.ts`](../../../compiler/tests/runtime/s2_8_bypass_tests.ts)（L33–49, L174–357）：通过 `load(..., { strict })` 切换严格模式（零新增模块级状态），追加 4 组 `E0335` 绕检运行期后果与近邻正例测试，覆盖 `gc` 强环（`W7 S6`）、句柄表顺序依赖链（`27/D-1`）、句柄载荷与 `heap dyn` 擦除反序析构、`rcheck` guard 入非树载体 `[FENCE_ESCAPE]` 及改存弱柄 `handle S` 近邻正例（返回 `"42"`）。
3. **台账与回测清单同步**：
   - [`docs/design/specs/tests/defect_ledger.md`](../../design/specs/tests/defect_ledger.md)（L521）：§D `RISK-1` 状态由 `风险` 更新为 `已修`。
   - [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)：`G-49`、`G-50`（含拍板原文笔误说明及 `call_sig.ts:960/971` 文案残留退役时机）、`G-51` 追加“已修，待验收”；`G-05`、`G-52` 追加 `S2.8-2` 推进记录；新登 `G-53`（Arena `p.get()?.f = v` `E0106` vs `E0324` 不一致，待用户裁定）。
   - [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)：同步 §1 `E2`、`E12`、`E15`、`E16`、`E20`、`E23`、`E24` 提交态实测基线。

---

## 2. 失败关闭防线逐号落点核对

| 编号 | 落点（`文件:行号`） | 核验状态 |
| :---: | :--- | :---: |
| **FC-1** | `docs/design/specs/next/08_diagnostics_registry.md:129`、`core/02_ownership_and_borrowing.md:297`、`next/05_handle_and_runtime_borrow.md:16` | ✅ `diag-sync` 幂等，`diag-check` 与 `spec_audit` `D2=0` |
| **FC-2** | `docs/design/specs/next/05_handle_and_runtime_borrow.md:386,423` | ✅ `spec_audit` `next/05` `D1=0` |
| **FC-3** | `docs/design/specs/next/05_handle_and_runtime_borrow.md:128..595`（12 个 `jenny` 块 + 1 个 `text` 块） | ✅ `spec_audit` `next/05` `D3=0, D3f=0`；5 个 `expect=` 块真实 CLI 复核精确匹配 |
| **FC-4** | `docs/design/specs/next/05_handle_and_runtime_borrow.md:4..660`、`core/02_ownership_and_borrowing.md:297` | ✅ `spec_audit` `next/05` `D5=0`、`core/02` `D5=0` |
| **FC-5** | `compiler/tools/spec_audit.ts:30-33`、`compiler/tests/surface/spec_audit_tests.ts:251-264` | ✅ 无参/`--json` 退出码 `0`，M1a/M1b 变异退出码 `1` |
| **FC-6** | `compiler/tests/spec_corpus/E0348/E0348-{N25,N26,N27,N28,P5}.jn` | ✅ 一分支一文件，`E16` 2896 条（`run 2874/2874`）全过 |
| **FC-7** | `compiler/tests/runtime/s2_8_bypass_tests.ts:33-49,174-357` | ✅ 双前置校验 + 默认/严格双模式断言，`E20` 164 通过，M2 变异退出码 `1` |

---

## 3. 验证实测记录

1. **G2 先红验证**（加入 `ZERO_DEBT_VOLUMES` 与 `spec_audit_tests.ts` 断言、未改 `next/05` 时）：
   - `cd compiler && node tools/spec_audit.ts` → 退出码 **`1`**，`[ZERO_DEBT]` 精确拦截 `next/05` 17 条违例（`D1=2, D3=2, D3f=5, D5=8`）；
   - `cd compiler && node tests/surface/run_tests.ts` → 退出码 **`1`**（第 31 项真实仓库零债断言失败）。
2. **核对补充 #7 真实 CLI 复核（`node src/jenny.ts check`）**：
   - `next/05` 全部 5 个 `expect=` 块：
     - 段#3 `overwrite_locked`（`expect=E0202`）→ `exit=1, actual=[E0202_VIEW_INVALIDATION]`；
     - 段#4 `move_locked_prefix`（`expect=E0202`）→ `exit=1, actual=[E0202_VIEW_INVALIDATION]`；
     - 段#5 `escape`（`expect=E0202`）→ `exit=1, actual=[E0202_VIEW_INVALIDATION]`（确认不带出 `W0201`）；
     - 段#9 `checkout_bad`（`expect=E0112,W0201`）→ `exit=1, actual=[E0112_UNKNOWN_ATTRIBUTE,W0201_GUARD_ESCAPE]`；
     - 段#11 `static SESSION`（`expect=E0704`）→ `exit=1, actual=[E0704_CROSS_DOMAIN_SEND]`。
3. **G4 导出副本提交态全量自检（实现提交 `7f8cc39a`）**：
   - 命令：`D=$(mktemp -d) && git archive HEAD | tar -x -C "$D" && ln -s "$PWD/compiler/node_modules" "$D/compiler/node_modules" && (cd "$D/compiler" && node tools/regress.ts && node tools/regress.ts --catalog)`
   - 结果：**45 / 45 项全部通过**（总耗时 208.5s），`--catalog` **310 / 310 一致**：
     - `E1` `grammar-check`、`E2` `diag-check`（144 码 / 28 别名 / 26 panic 名）、`E3` `attr-check`（11 属性）、`E26` `builtin-check`（56 类 / 3 错误 / 50 常量 / 352 方法）：全部零漂移；
     - `E12` `surface`：**31 通过**；
     - `E15` `spec_audit`：退出码 `0`，**204 条**（`D1=20, D2=0, D3=19, D3f=28, D4=68, D5=69`），`next/05` 受控五维全 `0`（`D1=0, D2=0, D3=0, D3f=0, D5=0`）；
     - `E16` `spec_corpus --strict`：**2896 条**（`run 2874/2874`、`gap 18`、`known 4`，覆盖 128/128 码）；
     - `E19` `tsc`：0 错误；
     - `E20` `exec_tests`：**164 通过**；
     - `E23` `ref_exec`：接受且干净 607，健全性缺陷 `0/0`，审计缺陷 `0`；
     - `E24` `fuzz`（种子 1 × 1000）：健全性缺陷 `0/0`，审计缺陷 `0`；
     - `E37` `state_guard`：16 项一致，0 新增模块级状态。
4. **撤回变异（导出副本上实测，每刀必红）**：
   - **M1a**：将导出副本 `next/05` `expect=E0704` 改错为 `expect=E0345`，跑 `node tools/spec_audit.ts` → 退出码 **`1`**（`E15` 变红）；
   - **M1b**：在导出副本 `next/05` 恢复 `此处待用户裁定`，跑 `node tools/spec_audit.ts` → 退出码 **`1`**（`E15` 变红）；
   - **M2**：在导出副本 `s2_8_bypass_tests.ts` 注释掉 `a.next = a`（消除 `gc` 强环泄漏），跑 `node tests/runtime/exec_tests.ts` → 退出码 **`1`**（`E20` 变红）。
5. **补丁指标**：本单未修改 `compiler/src/` 下的语义、降级或后端通道源码，按实施 SOP §4.1 第 4 条免跑 `patch_census.py`。

---

## 4. 没做 / 交接

- **实现提交**：`7f8cc39a`（`feat(spec+compiler)`），后续日志与交接单汇总提交紧随其后。
- **声称达成与关闭**：`G-49`、`G-50`、`G-51` 标为“已修，待验收”（待验收通过后由验收线标为“已验收”）；`G-05` 推进 `next/05` 清零并锁入 `ZERO_DEBT_VOLUMES`；`defect_ledger.md` §D `RISK-1` 翻为 `已修`；新登记 `G-53`（Arena `p.get()?.f = v` 诊断码不一致，待用户裁定）。
- **修法性质汇总**：根本 3 项（规范裁定回填与真值源同步、`spec_audit` 硬门禁纳管、`E0335` 绕检双模式验证），补丁 0 项，临时措施 0 项（无新登记、无退役）。
- **已知未做（按交接单 §2 范围边界留待后续切片）**：
  - `next/05` 卷首成熟度仍为“候选”，`next/08` 中 `E0227`/`E0326`/`E0335`/`W0201`/`W0308` 与运行期故障状态列留 `S2.8-Z` 统一翻转；
  - `call_sig.ts:960/971` 旧报错文案留待下次触碰该文件时同步改为引用 `core/02 §3.5`（已登记在 `G-50`）；
  - 新登记 `G-53` 留待用户裁定后单独排期处理。

