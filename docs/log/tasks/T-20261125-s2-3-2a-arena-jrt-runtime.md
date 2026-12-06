# T-20261125-s2-3-2a-arena-jrt-runtime：`S2.3-2` 第 1 单——Arena `jrt` 运行期语义

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md`](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)
- **分支和起点：** `orch/T-20261125-s2-3-2a-arena-jrt-runtime`，`10a4b610`（对照基准 `origin/develop`；本轮基于 Q1 拍板提交 `10b57061` 修订）
- **完整共用结构设计卡（覆盖 2a + 2b 两单）：** [`docs/plan/archive/s2_3_2_arena_jrt_design.md`](../../plan/archive/s2_3_2_arena_jrt_design.md)

---

## 第 0 步设计卡摘要（v2，已合入 R1～R6 与决策 Q1）

完整四项内容（基准与现状实测、消费方核对、触点清单、按 AST 消费点与运行期不变量清点的失败关闭防线清单、验收矩阵、26 条 `exec: skip` 与 P-35 用例去向、台账扫描、分批与 12 刀撤回变异、决策 Q1 拍板结论及第 2 单预留框架）均已落盘至 [`docs/plan/archive/s2_3_2_arena_jrt_design.md`](../../plan/archive/s2_3_2_arena_jrt_design.md)。此处摘录核心口径供快速审阅：

### 1. 改什么
- **中立层单一真值源下沉（防坑 2，R3 选方案 (a)，零检查器结论漂移）**：新增 `compiler/src/core/safe_scope.ts` 与 `compiler/src/core/arena_access.ts`（**均只 import `core/ast.ts` / `frontend/span.ts`，零 `verify/` 反向导入、零新增 `core/ → sema/` 依赖**；`lastArenaIndirectionInExpr` 等采用回调注入；Arena 闭集内建方法由 `verify/arena/arena_typing.ts` 与 `backend/js/arena_emit.ts` 直接消费 `sema/builtin_index.ts` 单一真值源）。`core/arena_access.ts` 提供按“父 Core 节点 + 子表达式”判定 `get()` 借用/复制角色的唯一函数 `classifyArenaGetRole`，`borrow_cfg/ir.ts` 为 `BcStmt("bind")` 补可选 `srcStmt`，`verify/ownership_checker.ts`（`:361`/`:1335`/`:2045–:2061`）经 `BcExpr.src`/`BcStmt.srcStmt` 强制改用该函数并与 `gen.ts` 共用（显式定性 `val r: T = p.get()?`、`var r = p.get()?`、`val r = own p.get()?`、带括号写法、`??` 右侧 5 类边界，并以 `impact_scan` 零漂移 + 全量语料一致性测试双锁）。
- **Arena 运行期本体（防坑 1，R1/R2 对齐规范）**：新增 `compiler/runtime/arena_rt.ts`，实现全局分段 `ArenaTable`（LIFO 复用、`owner_domain` 校验、**R1 销毁先 `entry.gen++` 再判 `entry.gen >= arenaGenCap` 饱和退役永不入栈**、**R2 校验谓词严格只用三条规范条件 `ptr !== null && entry.ownerDomain === currentDomain && entry.gen === ptr.gen`，`entry.state === "Live"` 仅作通过后的内部断言**、`BORROW_COUNT_OVERFLOW` 上限 `u32::MAX`、`cap < 0` 先按临时措施 [`T14`](../../ledger/compiler.md) 抛 `Fault("OUT_OF_MEMORY")` 并登记缺口 [`G-37`](../../ledger/spec_gap_ledger.md)）、首块头部侧表（`active_muts` / `active_reads` / `active_slice_reads` 区间求交）、可观测释放的 `ArenaChunk`（释放后置 `freed = true` + `cell.dead = true` 且零钩子不调 `dropValue`）、`BumpArena` 三步销毁与 `KR` 延迟释放、`ArenaGuardV`（作为 `GuardV` 第 3 通道挂接 `S2.2-3` §2.6 `dropValue` 单一出口释放）、`ARENA_STALE_ACCESS` 诊断事件（归 F 类故障，带逻辑点位、`(idx, gen)` 与 `@safe` 位置/理由）、默认轨/可选轨/直访轨完整冲突分流；`jrt.ts` 仅加薄胶水并从 `BUILTIN_ERRORS_ALL` 派生登记 `ArenaError`。
- **后端单一发射出口与显式声明的唯一例外（R4）**：新增 `compiler/src/backend/js/arena_emit.ts`（`ArenaEmitter` + `ArenaElidePolicy`，本单挂 `NO_ELIDE_POLICY`，不实现第 2 单开关）；所有静态类型为 `arena` 胖指针的访问全部经 `ArenaEmitter.emitAccess` 发出；**显式声明唯一封闭例外**：`val m: []T = s.get_mut()?` 派生的 `m[i]` 因静态类型擦除为普通 `[]T`，其单元素写检查点与单元素 `mut` 借用由 `jrt` 经 `Loc.arenaSliceElem` 动态触发，在第 2 单中明确声明为**不可消除**。`run.ts` 扩展 `BumpArena` / `arena` 样本合成（含递归防环、`TypeAliasDecl` 与跨模块结构）；**按 Q1 A5(i)-B 不改 `spec_corpus.ts`**。
- **语料与测试**：清零 26 条指向 `S2.3-2` 的 `exec: skip`（21 真跑 + 5 泛型辅助改标 `exec: driver`，其中 `W0307-P2.jn` 按 Q1 A5(i)-B 保留原 `test` 块并补等价自由函数真跑，同时在 `exec_tests.ts` 直接运行该 `test` 块）；落地 `b01`～`b04`、P-35 P1～P11、N19、T1～T5、T12、T12b、反例运行级格 `ANV-1`～`ANV-8`、`ArenaError.error_code` 单测、R3 一致性守卫、独立性导入守卫与 12 刀撤回变异（M1 用表项已复用格、M2 用 Live+gen 匹配异域注入格、M5 用调小 `arenaGenCap` 退役后新分配不得拿同 `idx` 格）。
- **规模与熔断**：Batch 1 若超过约 40 分钟立即停下经 `NEED_HUMAN` 报再拆方案，绝不自行缩小范围（铁律 8）。

### 2. 不改什么
- 不实现 `next/04 §4.5` / `§9.2` 检查消除与开关差分（A6 属第 2 单，本单只预留 `ArenaElidePolicy` 接口，留第 2 单 `T-20261125-s2-3-2b-arena-elide-diff`）。
- 不改语言规范的语义规则；按决策 Q1 A1-A，本单不同步 `runtime/03 §1`（已登记 `G-35`）；按 Q1 A5(ii)，不写任何把 `BumpArena.new` 负 `cap` 行为锁死为规范的语料（已登记 `G-37` 与 `T14`）。
- 按决策 Q1 A5(i)-B，不改 `compiler/tools/spec_corpus.ts` 的 `ld.tests` 行为，不影响 `E0106-P8`～`P13` 等非 Arena 含 `test` 块语料。
- 不改检查器（`verify/`）对既有语料的任何判定结论（仅做纯分类器向 `core/` 搬迁与 `ownership_checker.ts` 接入，锁 `impact_scan` 零差异）；`backend/js/`、`runtime/` 与 `core/` 严禁新增任何 `verify/` 导入。
- 不实现跨线程移交（`P-21 丙`）、`gc` 运行时（`S2.4`，故 T6 保持 skip）、`@tls static`（故 T7 保持 skip）、`async`/`.await`（故跨 `.await` 语法格保持 skip）。
- 不做 `S2.3-3` 的矩阵扩格与 fuzz 算子；不修复台账中与本单根因独立的既有项（`D78`、`D79`、`D127`、`D138`、`D146`、`D147`、`D170`、`D215`、`D242`、`D245`、`D251`、`D252`、`D256`～`D258` 等）。
- 不改编排器与钩子脚本。

### 3. 失败关闭（FC）防线摘要（详表见设计卡 §5，零未决项）
- **运行期不变量（FC-1～FC-11）**：认不出的 Arena 操作/方法拒收；`KR` 下溢内部断言；侧表摘除未命中内部断言；访问已释放块 `Violation("UAF")`；校验严格用规范三条谓词且通过后断言 `entry.state === "Live"`（R2）；`owner_domain` 失配判失效；守卫双释 `DOUBLE_DROP` / 漏释 `LEAK`；块释放零钩子不调 `dropValue` 断言；`KR` 满报 `BORROW_COUNT_OVERFLOW`、销毁先 `gen++` 达 `arenaGenCap` 永久退役（R1）；未知/不符值种类断言或 `TypeConfusion`；`BumpArena` 重复析构 `DOUBLE_DROP`。
- **AST 消费点系统清点（FC-12～FC-18）**：覆盖 `NewExpr(arena)`、`CallExpr`（静态/内建/穿透/`alloc_slice_fill` 负长溢出报 `ARENA_SLICE_BAD_LENGTH`、`BumpArena.new` 负 `cap` 暂按 `TEMP(T14)` 报 `OUT_OF_MEMORY`）、`FieldExpr`/`UnaryExpr(*)`/`IndexExpr`（越界 `INDEX_OUT_OF_BOUNDS`）、`AssignStmt`/`LValue`/`PlaceCall`/`op=`（R5 定锤：`jrt` 不复判 `ptr.mut === true`，与 `ANV-4` 一致；`arena str` 写报 `TypeConfusion`、非 `get_mut` `PlaceCall` 报 `Unsupported`、所有 Arena 写必过全侧表写检查点）、`ForStmt`/`ClosureExpr`/`AwaitExpr`（`AwaitExpr` 维持 `Unsupported`）、`MatchExpr`/`IsTestExpr`/`GuardStmt`/`ValStmt`（`is null` C15、`variant` 不脱壳、`bindPayload` 移交 `ArenaGuardV`）、`ReturnStmt`/`PropagateExpr`/`CatchExpr`/`DropStmt`/`TypeQueryExpr`（`retBinding` 不移出 `ArenaGuardV`）。

### 4. 探针维度
1. **胖指针 5 形态（`arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`，含 `null` 与空非空切片）× 操作 × 域 5 态（Live / Free / Pending / Reused / Retired）**；
2. **全部入口（6 写 + 4 读借 + 复制位 + 单字段读 + `get_opt`，含 R3 五种 `get()?` 边界形态）× 6 种冲突状态（无 / 同对象读 / 同对象写 / 同域不同对象 / 切片区间相交 / 切片区间不相交）**；
3. **10 类出口形态 × 12 类持有形态的 `KR` 与侧表恰好释放一次**；
4. **反例运行级验证（`ANV-1`～`ANV-8`：`E0322`、`E0328`、`E0345` 窄化禁令、`E0324` 静态拦截、`E0202`、`E0211`、`E0329`、`E0216` 经 `--unchecked` 送入 `jrt`）**；
5. **12 刀撤回变异（含 R1 M5 / R2 M1、M2 隔离格）、R3 借用位一致性测试与独立性导入守卫**。

### 5. 第 0 步核实、台账登记与决策 Q1
- 复跑基线探针 `b01`～`b04`：`check --allow-vnext` 全部零诊断，`run --fn main --allow-vnext` 全部 `unrunnable`（失败关闭成立）。
- 导出副本删去 26 条指向 `S2.3-2` 的 `exec: skip` 实跑 `spec_corpus --verbose`：`E0331-P2` 已通过（陈旧 skip），其余 25 条中 4 条 `unrunnable`、20 条 `driver`（含 5 条泛型函数）、1 条 `noentry`（`W0307-P2` 仅含 `test` 块）。
- 规范缺口与临时措施已登记台账：
  - **`G-35`**（[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）：`runtime/03 §1` 落后于 `next/04` + `next/08`，决策 Q1 A1-A 本单不同步；
  - **`G-36`**（[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）：`next/04 §6.6` L568 措辞残留，按 `next/04 §4.1` / `§4.2` 执行；
  - **`G-37`**（[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）+ **`T14`**（[`compiler.md`](../../ledger/compiler.md)）：`BumpArena.new(cap: isize)` 负 `cap` 规范未定义，本单暂按 `// TEMP(T14)` 抛 `OUT_OF_MEMORY` 失败关闭且不写锁定语料，待用户裁定后退役。
- 决策 Q1（2026-11-25 拍板 A）：A1=A、A2=A、A3=A、A4=A、A5(i)=B、A5(ii)=`G-37`+`T14`、A6=A（留第 2 单）。

---

## `impact-predict`

本单只实现 `jrt` 运行期与 `backend/js/` 代码生成，将 `@safe` 与 Arena 纯分类器无行为漂移地搬迁至中立层 `core/`（`ownership_checker.ts` 经 `BcExpr.src` 改用同一分类器），不改 `spec_corpus.ts`（不影响 `E0106-P8`～`P13`），`W0307-P2.jn` 维持 `expect: -` 零诊断，不改变检查器对任何既有语料的诊断结论：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": ["library/std/mem/mod.jni"]
}
```

> 2026-11-25 合入前预演修复 `D262`（`claude-code`）追加：测试块体进借用层后，`library/std/mem/mod.jni` 的测试块 `replace(mut a, own 99)` 新增 1 条 `W0203_REDUNDANT_OWN` 警告（0 错误 → 0 错误）；全仓其余 4765 个文件诊断不变，新增拒绝 / 新增接受 0。

---

## 编码实施记录（2026-11-25）

### 1. 做了什么与修法性质

| 序号 | 改动项 | 涉及文件 | 修法性质 | 说明 |
| :-: | :--- | :--- | :---: | :--- |
| 1 | 中立层 `@safe` 作用域与 Arena 访问分类器下沉 + `verify/` 强制接入（含第 0 步核对补充 `D261` 与缺失 `src` 失败关闭 `skip()`） | `compiler/src/core/safe_scope.ts`、`compiler/src/core/arena_access.ts`、`compiler/src/verify/safe_attr.ts`、`compiler/src/verify/arena/arena_typing.ts`、`compiler/src/verify/borrow_cfg/ir.ts`、`compiler/src/verify/borrow_cfg/build.ts`、`compiler/src/verify/ownership_checker.ts`、`docs/ledger/compiler.md` | **根本** | `core/` 零 `sema/`/`verify/` 依赖（回调注入）；`ownership_checker.ts` 保留 `var r = p.get()?` 既有域锁并登记 `D261`，`impact_scan` 零漂移 |
| 2 | Arena `jrt` 运行期本体（`BumpArena`、全局 `ArenaTable`、LIFO 复用、R1 先增后判退役、R2 规范三条件 + `Live` 断言、`KR` 延迟释放、活跃读写侧表、`arena str` 负命名空间防假碰撞、可观测释放与 FC-8 零钩子断言、`ARENA_STALE_ACCESS` 事件、默认/可选/直访冲突分流、`ArenaError` 单一真值源登记） | `compiler/runtime/arena_rt.ts`、`compiler/runtime/jrt.ts` | **根本** | 全部运行期状态挂在 `Runtime` 实例，无模块级全局状态（E37 清洁）；测试实施期间由 `p1_p2_p5_p8` 抓出 `arena str` 字符区间与同块 `chunk.cells` 槽位假碰撞并从根源以负命名空间隔离 |
| 3 | `BumpArena.new(cap: isize)` 负 `cap` 失败关闭 | `compiler/runtime/arena_rt.ts:324`（标 `// TEMP(T14)`） | **临时措施** | 对应规范缺口 `G-37`（决策 Q1 A5(ii)），仅 `jrt_tests.ts` 内部自检，未写锁定语料；待用户裁定 `G-37` 后按拍板退役 |
| 4 | 后端单一发射出口 `ArenaEmitter` + `NO_ELIDE_POLICY` + `gen.ts` 全形态接入（含 R4 唯一封闭例外 `Loc.arenaSliceElem` 动态触发与纯 `.jni` 无实现体 `impl` 方法不可执行桩） | `compiler/src/backend/js/arena_emit.ts`、`compiler/src/backend/js/gen.ts` | **根本** | 消费 `sema/builtin_index.ts` 单一真值源，零 `verify/` 导入；预留第 2 单 `ArenaElidePolicy` 接口不实现开关；纯 `.jni` 蓝图方法桩消除 `E23` `E0329-P5` 误报 `illtyped` |
| 5 | `run.ts` 自动驱动扩展 + 26 条 `S2.3-2` `exec: skip` 清零 + `grammar-sync` 生成物同步 | `compiler/src/backend/js/run.ts`、26 份 `compiler/tests/spec_corpus/` 文件、`compiler/GRAMMAR_CHECKLIST.md` | **根本** | 20 条真跑（含 `W0307-P2` 按 Q1 A5(i)-B 保留原 `test` 块并补等价自由函数）、5 条泛型辅助改标 `exec: driver`、1 条 `E0329-P5` 改标纯 `.jni` 蓝图无实现体跳过（`S2.3-2` 残留 `exec: skip` 为 0）；`AnnotatedStmt` `jrt` 证据列经 `grammar-sync` 自动翻为 `✅`；按 Q1 A5(i)-B 未改动 `spec_corpus.ts` |
| 6 | 全面测试矩阵与守卫 | `compiler/tests/builtins/run_tests.ts`、`compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/runtime/exec_tests.ts` | **根本** | 补 T31 `ArenaError` 合成方法、`jrt_tests` 7 组（§6.1/§6.2/R1/R2/M1–M12 隔离/FC-1～11/导入独立性守卫/R3 全量一致性守卫）、`exec_tests` 6 组（`b01`～`b04`/`W0307-P2` 原 `test` 块/P-35 P1–P11/N19/T1–T5/T12/T12b/`E0515-P34,P35`/§6.3 出口矩阵/`ANV-1`～`ANV-8`） |

### 2. 12 刀撤回变异实测结果（全部在导出副本验证，工作区零残留）

| 刀 | 撤回点 | 实测结果 | 触发变红的套件与实测失败摘要 |
| :-: | :--- | :---: | :--- |
| **M1** | 跳过 `entry.gen !== ptr.gen` 代际校验 | **RED ✅** | `jrt_tests.ts`：`FC-5 内部断言：表项 idx=0 通过三条件校验但状态非 Live（state=Pending）` |
| **M2** | 跳过 `entry.ownerDomain !== currentDomain` 校验 | **RED ✅** | `jrt_tests.ts`：Live+gen 匹配异域注入格 `应返回 Err，实际：res` |
| **M3** | 撤回 `dropArenaGuard` 的 `entry.borrow--` | **RED ✅** | `jrt_tests.ts`：释放后仍滞留 `Pending` 与 `borrow !== 0` |
| **M4** | 撤回 `dropBumpArena` 延迟释放判断（无视 `borrow` 直接释块） | **RED ✅** | `exec_tests.ts`：`cx01`/`ANV-5` 延迟释放旧读者触发 `UAF` |
| **M5** | 撤回 `entry.gen >= atab.genCap` 饱和退役 | **RED ✅** | `jrt_tests.ts`：退役后 `BumpArena.new` 复用了已退役 `idx=0` 断言失败 |
| **M6** | 撤回 `hasWriteConflictForObj` 的 `activeMuts` 检查 | **RED ✅** | `jrt_tests.ts`：活跃写期间写检查点未返 `Err(Borrowed)` |
| **M7** | 撤回 `hasWriteConflictForObj` 的 `activeReads` 检查 | **RED ✅** | `jrt_tests.ts`：活跃读期间写检查点未返 `Err(Borrowed)` |
| **M8** | 撤回 `hasWriteConflictForObj` 的 `activeSliceReads` 区间求交 | **RED ✅** | `jrt_tests.ts`：相交切片读期间 `s.at(2)` 写未返 `Err(Borrowed)` |
| **M9** | 撤回默认轨冲突返 `Err(ArenaError.Borrowed)` 改抛 `RBV` | **RED ✅** | `exec_tests.ts`：`b03` / `p10_cx02` 抛出 `Fault("RUNTIME_BORROW_VIOLATION")` 而非 `Err` |
| **M10** | 撤回 `get_opt()` 冲突返 `null` 改抛 `RBV` | **RED ✅** | `jrt_tests.ts`：冲突 `default_opt` 抛出 `Fault("RUNTIME_BORROW_VIOLATION")` |
| **M11** | 撤回 `freeArenaChunks` 全部释放标记（`chunk.freed`/`cell.dead`/`state`/`strBuf.freed`） | **RED ✅** | `jrt_tests.ts`：LIFO 复用使 `entry.head` 非空后，`elideCheck: true` 格 `应报 UAF，实际无违例`（初次跑 M11 时发现原测试未做 LIFO 复用被 `entry.head === null` 遮蔽，立即补强隔离格后稳定变红） |
| **M12** | 撤回零钩子解耦（在 `freeArenaChunks` 中对单元调 `dropValue`） | **RED ✅** | `jrt_tests.ts`：`FC-8 违例：Arena 块释放期间触发了 dropValue（+18）或用户 drop 钩子（+0）` |

### 3. `patch_census` 实测对照（相对 `origin/develop`）

- **汇总：** `S: 51 (+0)`、`F: 21 (+0)`、`T: 6 (+0)`、`W: 104 (+0)`、`G: 9 (+0)`、`K: 38 (+2)`、`R: 295 (+13)`。
- **逐项增减说明：**
  - `S / F / T / W / G` 全部 **`+0`**（零新增语法形状分派、零 AST 旁注表、零额外 `switch (x.kind)` 遍历入口）。
  - `K (+2)`（`../runtime/jrt.ts`：`4 → 6`）：为实现设计卡 FC-8 零钩子断言新增的 `private dropValueCallsCount = 0` 与 `private userDropHookCallsCount = 0` 单调计数器，仅随单次 `Runtime` 实例存在，非跨调用侧信道状态。
  - `R (+13)`（`jrt.ts +8`、`gen.ts +2`、`borrow_cfg/build.ts +1`、`ownership_checker.ts +2`）：均为注释中引用共用设计卡条款编号（`R1`/`R2`/`R3`/`R4`/`R5`）命中 `\bR[0-9]+\b` 正则，非验收补丁轮次标记。

### 4. 提交态实测验证结果

- `cd compiler && npm run typecheck`：**0 错误**。
- `cd compiler && node tests/builtins/run_tests.ts`：**31 / 31 通过**（新增 T31 `ArenaError` 合成方法族）。
- `cd compiler && node tests/runtime/jrt_tests.ts`：**91 / 91 通过**（新增 7 组 Arena 单测与守卫）。
- `cd compiler && node tests/runtime/exec_tests.ts`：**89 / 89 通过**（新增 6 组 Arena 端到端测试）。
- `cd compiler && node tools/spec_corpus.ts --strict`：**2042 条：run 2013/2013 通过；gap 25；known 4；覆盖 121/121 码**；26 条 `S2.3-2` `exec: skip` 清零为 0。
- `cd compiler && node tools/regress.ts`：**40 / 40 项全部通过**（含四个 `*-check`：`grammar-check` / `diag-check` / `attr-check` / `builtin-check`，`E23` 差分 `健全性缺陷 0（内存）/ 0（类型）`，`E37` 模块级状态登记 15/15 一致）。
- `cd compiler && node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
- `cd compiler && node tools/docs_audit.ts`：**失效链接 0 个**（145 个文件）。
- `cd compiler && node tools/impact_scan.ts`（对照 `origin/develop`）：**可比 4605；相同 4605；新增拒绝 0；新增接受 0；其他诊断变化 0**（26 个内容不同文件均为本单清理 `exec: skip` / `W0307-P2` 的既有 `expect: -` 正例）。
- `cd compiler && node tools/fuzz.ts --n 3000 --seed 2026112503`：**变异体 2414（跳过 586），参考执行累计 476,257 步，接受 378（干净 276，未验证 102），健全性缺陷 0（内存）/ 0（类型），R5b 不可达变多 0**。
- `node tools/preflight.ts --task T-20261125-s2-3-2a-arena-jrt-runtime --base origin/develop`：**退出码 0（8/8 PASS，覆盖 `75763036`）**。
- **实现提交：** `75763036`（`[agy-code] feat(compiler): 实现 S2.3-2a Arena jrt 运行期语义与单发射出口`）。

### 5. 没做 / 交接给第 2 单（`T-20261125-s2-3-2b-arena-elide-diff`）

- 不实现 `next/04 §4.5` / `§9.2` 检查消除与开关差分（已预留 `ArenaElidePolicy` 接口与 `opts.elideCheck`/`opts.elideBorrow` 及可观测块释放 `chunk.freed`/`cell.dead`/`strBuf.freed` 抓 `UAF` 基石）。
- `T6`（`gc` 内联宿主属 `S2.4`）、`T7`（`@tls static` 域结束拆除）、跨 `.await` 语法格（`v0.4`，底层侧表按值摘除 API 已在 `jrt_tests` 验证）保持 skip。
- 台账未决项：`D261`（`ownership_checker.ts` 对 `var r = p.get()?` 偏严 `E0202` 锁，待用户排期放宽）、`G-35`（`runtime/03 §1` 同步留阶段 4）、`G-36`（`next/04 §6.6` 措辞残留）、`G-37` + `T14`（`BumpArena.new` 负 `cap` 裁定与退役）。

---

## 返工轮记录（2026-11-25，决策 Q2 选 A：基线缺陷 `D260`）

- **触发原因**：验收轮主控新种子 `20280023` 在待验提交 `4a2f061a` 上命中 1 例类型健全性缺陷（`E0515/E0515-P24.jn` 经“值位替换为异类字面量”变异为 `impl<T: A | B> Store for W<T> { fn key(self) -> T { return null } }` 后零诊断接受、`jrt` 运行 `good()` 报 `illtyped: 未定义的方法 null.score`）。在 `origin/develop`（`c64d0033`）导出副本上实测 100% 复现（`jenny check` 退出码 0、`jenny run` 报 `illtyped`），确认为基线既有缺陷；经 `NEED_HUMAN` 上报 Q2，用户拍板 **A（授权本单顺手登记并修复 `D260`）**。
- **根本修复（修法性质：根本）**：修改 `compiler/src/verify/decl_check/literals.ts` `literalCompatCo`，将 `D86`/`D189` 的类型集约束形参逐候选校验循环提至 `fam === "null"` 分支之前，使 `null` 与全部标量字面量统一走同一逐候选判定（零重复分支，`badLitCandidate` 自动点名拒绝候选）；同步更新 `docs/ledger/compiler.md` 登记并标记 `D260` 为“已修（根本修复），🔎 自检通过，待独立验收”。
- **先红后绿一分支一文件语料（3 条）**：
  - `compiler/tests/spec_corpus/E0345/E0345-N321.jn`（`impl<T: A | B> Store for W<T>` 返回 `null`，种子 `20280023` 精确复现）：修前 0 诊断（红），修后报 `E0345` 点名候选 `A`；
  - `compiler/tests/spec_corpus/E0345/E0345-N322.jn`（混合候选 `T: i64? | B` 返回 `null`）：修前 0 诊断（红），修后报 `E0345` 点名候选 `B`；
  - `compiler/tests/spec_corpus/E0345/E0345-P84.jn`（全可空候选 `T: i64? | str?`、`T: A? | B?` 返回 `null`）：零诊断且 `good()` 在 `jrt` 实跑 `pass`。
- **撤回变异 `M13`（导出副本）**：将 `literals.ts` 恢复为 `origin/develop` 原文后，`spec_corpus --strict` 立即变红（`E0345-N321`、`E0345-N322` 均缺 `E0345`，`run 2014/2016`）。
- **返工轮实测结果**：
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 20280023 --show 0`：**变异体 2397（跳过 603），参考执行 190,352 步，接受 385（干净 289，未验证 96），健全性缺陷 0（内存）/ 0（类型），R5b 0**；
  - `cd compiler && node tools/regress.ts`：**40 / 40 项全部通过**（`spec_corpus` 2045 条：`run 2016/2016`）；
  - `cd compiler && node tools/regress.ts --catalog`：**出处 309 / 清单 309 一致**；
  - `cd compiler && node tools/docs_audit.ts`：**失效链接 0 个**；
  - `node tools/preflight.ts --task T-20261125-s2-3-2a-arena-jrt-runtime --base origin/develop`：**退出码 0（8/8 PASS，覆盖 `9b0832e0`，`literals.ts` 补丁指标 7 列全 `+0`，`impact_scan` 4605 可比文件零漂移）**；
  - **返工提交：** `9b0832e0`（`[agy-code] fix(compiler): 返工按 Q2 修复基线类型健全性缺陷 D260`）。

---

## 返工轮 #2 记录（2026-11-25，决策 Q3 选 A：补锁 V6 / V7 与恢复提案总表 P-35 状态栏）

- **触发原因**：复核验收报告 [`2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md`](../../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md)（待验提交 `1cfce95a`）实测健全性缺陷 0、`regress --full` 40/40、留出探针 76/76 全部通过且所有实现与 `D260` 修复均为根本，仅因 3 项补锁/文档问题退回返工；用户拍板 Q3 选 **A（按验收三项补锁）**，本轮不改动任何实现代码，无需更新台账（`docs/ledger/` 无改动）。
- **改动清单（修法性质：根本——测试与文档补锁，零实现改动）**：
  1. **补锁 V6（复制位界线）与 V7（同语句调用级守卫返回即释放）**：在 `compiler/tests/runtime/exec_tests.ts` 新增第 90 组用例 `Arena 返工补锁 V6（复制位界线不挂只读借用）与 V7（同语句调用级守卫返回即释放）`（程序 `p35_v6_v7_lock.jn` 经 `jenny check --allow-vnext` 实测 15 顶层声明、504 AST 节点、0 诊断通过），覆盖：
     - **V6（5 格）**：`@safe` `val v: Node = *p` 后直写 `p.kind = 5`（`15n`）、`@safe fn ret_deref(p) -> Node { return *p }` 后调用方 `p.set(..)?`（`48n`）、默认轨 `Wrap { n: p.get()? }` 后 `p.set(..)?`（`26n`）、默认轨 `o ?? p.get()?` 后 `p.set(..)?`（`37n`）、`@safe` `val elem: Node = s[0]` 后直写 `s[0].kind = 4`（`94n`）；
     - **V7（4 格）**：同语句 `@safe` `p.score() + p.bump()`（`32n`）、`rd(*p) + inc(mut p.kind)`（`1211n`）、`(*p).score() + (*p).bump()`（`32n`）、`p.get()?.score() + p.bump()`（`32n`）；
     - 同时修正 `exec_tests.ts` P3 用例中与两行代码不符的旧注释。
  2. **恢复 `docs/design/specs/proposal/README.md` P-35 状态栏原文**：逐字恢复 `origin/develop` 基线中含 `→ **已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）**` 的历史轨迹，仅在末尾追加本单 `S2.3-2a` 状态（`自检通过，待独立验收`），未覆盖任何历史记录、未提前写“已验收”。
  3. **同步回测清单**：更新 `docs/design/specs/tests/regression_catalog.md` `E20` 基线由 `89 通过` 为 `90 通过`。
- **补锁撤回变异实测（导出副本验证，工作区零残留）**：

| 刀 | 撤回点 | 实测结果 | 触发变红的套件与实测失败摘要 |
| :-: | :--- | :---: | :--- |
| **M14 (V6)** | `compiler/src/backend/js/gen.ts:2914` `UnaryExpr("*")` 由 `"read_copy"` 改为 `"borrow_read_obj"` | **RED ✅** | `exec_tests.ts` 退出码 1：`Fault [Error]: RUNTIME_BORROW_VIOLATION: Arena 对象 #1[0] 存在冲突的活跃读/写借用，写入被拒 @p35_v6_v7_lock.jn:25:3`（`v6_safe_copy_then_write`） |
| **M15 (V7)** | `compiler/runtime/jrt.ts:1054` `dropTempCell` 函数体置空（令调用级守卫延迟至语句末释放） | **RED ✅** | `exec_tests.ts` 退出码 1：`Fault [Error]: RUNTIME_BORROW_VIOLATION: Arena 对象 #11[0] 存在冲突的活跃读/写借用 @p35_v6_v7_lock.jn:75:28`（`v7_same_stmt_method`） |

- **返工轮 #2 实测结果**：
  - `cd compiler && node tests/runtime/exec_tests.ts`：**90 / 90 通过**；
  - `cd compiler && npm run typecheck`：**0 错误**；
  - `cd compiler && node tools/regress.ts`：**40 / 40 项全部通过**（`E16` 2045 条 `run 2016/2016`、`E18` 91 通过、`E20` 90 通过、`E23` 健全性缺陷 0/0、`E24` 健全性缺陷 0/0）；
  - `cd compiler && node tools/regress.ts --catalog`：**出处 309 / 清单 309 一致**；
  - `cd compiler && node tools/docs_audit.ts`：**失效链接 0 个**（145 个文件）；
  - `node tools/preflight.ts --task T-20261125-s2-3-2a-arena-jrt-runtime --base origin/develop`：**退出码 0（8/8 PASS，覆盖 `095a95ae`，`impact_scan` 4605 个可比文件零漂移，`patch_census` 7 列相对返工轮 #1 全 `+0`）**；
  - **返工 #2 提交：** `095a95ae`（`[agy-code] test(compiler): 返工 #2 按 Q3 补锁 V6/V7 测例并恢复 P-35 状态栏`）。

---

## 合入前预演修复记录（2026-11-25，Q4：用户选 A；`claude-code`）

- **起因：** 合入前门禁预演 `--no-ff` 合并 `origin/develop`（`45565179`）冲突：`docs/ledger/compiler.md`、`docs/tests/fuzz_seeds.json`。
- **解冲突（合并提交 `e334c855`）：** 本单 `D259` 与已合入的 `T-20261125-assoc-proj-category` 的 `D259` 撞号，本单改编 **`D261`**（同步 `ownership_checker.ts` 注释、`jrt_tests.ts`、回测清单与本日志；验收报告与留出探针保留原文，台账行注明原编号）；`fuzz_seeds.json` 两批分配记录合并，`next_seed` 取 `20280026`（两批并行各自分配了 `20280023`/`20280024`，编排器种子去重看不到另一台机器未合入分支上的分配）。
- **合并后 `regress --full` 39/40：** E24（`fuzz --seed 1`）命中 1 例内存健全性缺陷。最小化程序在合并前分支 `e4ecfbf8` 与 `origin/develop` 上同样零诊断并泄漏——基线既有；合并只是改变了语料组成，使种子 1 选中了这条变异。
- **根因与修复（`D262`，根本）：** `verify/borrow_cfg/build.ts` 第 2 遍只收集函数与方法，`test` 块体从不进所有权检查。按 surface/02 §2“块体按 `-> void!` 函数体处理”，新增 `testBlockAsFn` 把测试块包成无形参、返回 `void!` 的函数交 `pushFn`。
- **先红后绿：** 新增 `E0211-N63`、`E0201-N58`（修前缺码，2 条红）与正例 `E0201-P21`（修前后均绿，`jrt` 跑通）。
- **撤回变异 M14（导出副本）：** 去掉 `BlueprintTestBlock` 分支 → `E0211-N63`、`E0201-N58` 变红。
- **实测：** `regress --full` 40/40（E24 健全性缺陷 0/0）；`--catalog` 309/309 一致；`compiler` `tsc` 0 错误；`impact_scan`（修复前合并树 → 修复后）相同 4765、其他诊断变化 1（`library/std/mem/mod.jni` 新增 `W0203`，已写入 `impact-predict`），新增拒绝 / 接受 0。
- **状态：** 🔎 自检通过，待独立验收（合并与 `D262` 均在原验收提交 `2778e778` 之后，需重新验收）。

## 需留意事项（告知）

1. **新登记台账（供合并与后续排期知情）**：
   - [`D261`](../../ledger/compiler.md)：`verify/ownership_checker.ts` 维持 `var r = p.get()?` 既有域锁（`E0202` 偏严但健全，满足本单检查器零漂移约束），运行期按规范复制位执行，后续可择机排期放宽；
   - [`D260`](../../ledger/compiler.md)：返工轮 #1 经用户 Q2 授权顺修的 `origin/develop` 基线既有类型健全性缺陷（`literals.ts` `null` 进非空类型集形参漏检），已标注“已修（根本修复），待验收线关闭”；
   - [`G-35`](../../ledger/spec_gap_ledger.md)（`runtime/03 §1` 滞后，按 Q1 A1-A 留阶段 4）、[`G-36`](../../ledger/spec_gap_ledger.md)（`next/04 §6.6` 措辞残留）、[`G-37`](../../ledger/spec_gap_ledger.md) + [`T14`](../../ledger/compiler.md)（`BumpArena.new` 负 `cap` 临时措施 `OUT_OF_MEMORY`，待裁定退役）。
2. **返工轮 #2 范围边界**：本轮仅补锁 `exec_tests.ts`（V6/V7 + 修正 P3 注释）、恢复 `docs/design/specs/proposal/README.md` P-35 历史轨迹并同步 `regression_catalog.md` 与收口文档，未改动任何编译器源码或运行时源码。
3. **交接给第 2 单（`T-20261125-s2-3-2b-arena-elide-diff`）**：`next/04 §4.5`/`§9.2` 检查消除与开关差分（`ArenaElidePolicy` 接口已就位）；`T6`（`gc` 属 `S2.4`）、`T7`（`@tls static`）、跨 `.await` 语法格（`v0.4`）保持 skip。

---

## 流程摩擦

- **第 0 步首轮（已报）**：
  1. 提示词与交接单对设计卡落盘路径描述不一致（已双向兼顾）；
  2. `spec_gap_ledger.md` §4 既有统计滞后 1 条（已校准）。
- **第 0 步返工轮（已报）**：无。
- **编码阶段（已报）**：
  1. 清理 26 条 `S2.3-2` `exec: skip` 时发现 `E0329-P5/pa/pkg.jni` 仅声明了 `pub fn get(self, d: i64) -> i64` 而无 `.jn` 实现体（此前被 `S2.3-2` skip 掩盖），且 `gen.ts` 对无实现体的纯 `.jni` `impl` 方法此前未登记不可执行桩，导致 `E23`（`ref_exec.ts`）将其误报为类型健全性缺陷（`illtyped: 未定义的方法 rec.get`）。已在 `gen.ts` 按外部自由函数同口径补登记 `Unrunnable` 桩并将 `E0329-P5` 标为非 Arena 的纯 `.jni` 蓝图跳过（同 `E0207-P24` 惯例）；
  2. `docs/tests/patch_census.py` 的 `R` 列正则 `\bR[0-9]+\b` 将注释中引用设计卡条款编号（如 `R1`/`R2`/`R3`/`R4`/`R5`）也计入了轮次补丁计数（`+13`），实际并非补丁轮次标记，已在日志逐项说明。
- **返工轮 #1（已报）**：无。
- **返工轮 #2（本轮新增）**：无。
