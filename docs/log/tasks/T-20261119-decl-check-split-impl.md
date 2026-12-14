# T-20261119-decl-check-split-impl：`decl_check.ts` 按职责拆分——编码任务日志

- **执行：** `claude-code`。分支 `fix-1118`（用户 2026-11-19 指定，不改写已有提交）。
- **交接单：** [`T-20261119-decl-check-split-impl`](../../handoff/T-20261119-decl-check-split-impl.md)；**设计卡：** [`decl_check_split_design.md`](../../plan/archive/decl_check_split_design.md) v1 + 附录 A（补写后见附录 B）。
- **环境（附录 A `m6`）：** `Linux 7.0.0-43-generic aarch64`、`node v26.12.1`、`tsc 5.9.2`。
- **修法性质：** 纯结构重构，行为完全不变；不改诊断码、文案或规则。
- **状态：** 第 0 步已由验收线核对通过（用户 2026-11-19 “已验收”）；第 1 段完成（提交 `5e326818`），**待验收线核对 codemod 与等价性脚本在真实搬迁上的效果**；第 1～5 段全部完成（提交 `5e326818`、`987ea1a1`、`5502ca0a`、`f200a05f`、`4538fb39`），自检通过，待独立验收。

## 第 0 步：补写设计卡、换基准重测（只改文档）

- **起点：** `0caf49ce`。开工时主线三单已由验收线验收（`ee3c49ad`、`0caf49ce`），所以没有“等验收再开工”的阻塞。
- **做了什么：** 按附录 A 在设计卡正文补写 `M1`（§6.0 改写机制与等价性核对、§6 通用门禁第 5 条、§7 `FC-10`）、`m1`（`decl_index.ts`）、`m2`（`unprovable.ts` 拆为三个文件）、`m3`（§2.3 第 III′ 组）、`m4`（`FC-6` 与探针）、`m5`（新种子 `20262611`）、`m6`（Linux）；卷首 `R1`～`R4` 写“用户 2026-11-19 取 A”，状态改“v1 + 附录 A 补写，编码中”；对账见设计卡附录 B。附录 A 原文逐字未改（已与 `HEAD` 版本比对）。
- **换基准重测：** 在 `0caf49ce` 上重跑 §1.1、§1.2 命令与 §2.1 闭包审计脚本，输出原样贴进卡里；正文全部 `文件:行号` 按 25 个差异块映射后用 AST 校验。结果：`decl_check.ts` 10,281 行；`checkDeclRules` `:1588`–`:9927`；定义 258；**共享绑定仍 54 项，无新增、无消失**；新增的内部函数 3 个（`derefOf`、`warnDiscardedDeref`、`showElem`）及顶层码常量 `W0305` 已分配模块；SCC 213 / 178 / 8（多一个 `showType` ↔ `showElem`），`synth` 到 `check` 仍无调用边，`call_sig → synth` 仍是唯一上行边。
- **探针（`m4`）：** [`docs/design/archive/v0.2-acceptance-probes/2026-11-19_decl_split_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-19_decl_split_probes/README.md)。不对称可观测（`invariant need(self.v)` 在 `T: A | B` 下误报 `E0515`，`fn` / `impl` 里零诊断），本次不修，建议验收线登记台账。
- **没有改 `compiler/`：** `git diff --stat 0caf49ce -- compiler` 为空。

## 请验收线判断

1. **终点对照基准：** 交接单“完成标准”写“相对 `e97a8c34` 的 `impact_scan` 零差异”，又说基准改为开工时最新提交；两处矛盾。本卡取 `0caf49ce`（设计卡附录 B.3）。
2. **`m2` 选了“拆”：** `unprovable.ts` → `unprovable.ts` + `probe_guard.ts` + `member_access.ts`，模块总数 16 → 18（加入口共 19 个文件），层序 19 层；已在 `0caf49ce` 的调用图上验证无新增上行边。
3. **脚本名与位置：** `tools/decl_split.ts`、`tools/decl_split_manifest.ts`、`tools/decl_split_equiv.ts`，第 1 段随代码提交；本步只写规格。
4. **`derefOf` 归 `compat.ts`、`warnDiscardedDeref` 归 `check.ts`、`showElem` 归 `ctfe.ts`：** 依据是调用关系（设计卡附录 B.2）。

## 第 1 段：顶层拆出（提交 `5e326818`；起点 `055cee7d`，`compiler/` 树与 `0caf49ce` 相同）

- **环境：** `Linux 7.0.0-43-generic aarch64`、`node v26.12.1`、`tsc 5.9.2`。
- **做了什么：** 新增 `tools/decl_split.ts`（codemod）、`tools/decl_split_manifest.ts`（归属清单）、`tools/decl_split_equiv.ts`（等价性核对）；`node tools/decl_split.ts apply --segment 1` 把 131 条顶层语句搬进 `src/verify/decl_check/{codes,type_utils,impl_pat,decl_index}.ts`（62 + 39 + 19 + 11），原样取声明文本（含前导注释），import 头由符号解析自动生成，入口 `decl_check.ts` 回灌 4 条 import，10,281 行 → 8,978 行（import 多行展开后；搬走的语句约 1,410 行）。`gen.ts` 的 import 拆到 `type_utils.ts`、`impl_pat.ts`（设计卡 §4.2，手改）。`docs/tests/patch_census.py` 并入 `verify/decl_check/*.ts`（`R3`）。
- **先红 / 后绿：** 先 `plan` 列清单，再 `apply`。第一次 `apply` 后 `tsc` 红 14 条：5 条是 `gen.ts` 旧 import 与由此带出的 5 条隐式 any（预期，手改）；1 条是 `FIX` 补 `as const`——`FIX` 在 `0caf49ce` 上已经是 `as const satisfies Record<string, string>`，重复加断言报 TS1355；其余是脚本里一处类型转换。处理：从上一段副本恢复入口文件、删掉生成目录，清单里去掉 `FIX` 的补标注项、脚本补类型转换，重新 `apply`。结论：**`FIX` 不需要补标注，设计卡 `m3` 写的 10 项实为 9 项**，已在卡里更正（§2.3 第 III′ 组、`FC-3`、附录 B.1）。
- **补标注（`FC-3`）：** 搬迁时给 `SYNTH_ERROR_METHODS`、`INT_BYTES`、`INT_RANGES`、`FLOATS`、`SCALARS`、`TYPE_KINDS`、`EXPR_KINDS`、`ALLOWED_OPERATORS`、`BINARY_ARITH_BIT_OPS` 补 `Readonly*` 标注（`tsc` 0 错误，推断出的键类型不变）。这是设计卡 §6.0 三类允许差异之外的一类，**等价性脚本比较时去掉这 9 项的类型标注并单独计数**（输出“其中 9 项仅补了只读标注”）；请验收线确认这样处理。
- **门禁（在导出副本 `cur_p1b` 上，`PREV` = `0caf49ce` 的 `git archive`）：**
  - `tsc` 0 错误；`regress --full` **39 / 39**（`E19` tsc 0 错误、`E23` 差分干净 365 / 未验证 126 / 缺陷 0·0、`E24` 缺陷 0·0、`E34` capability 跳过 0、`E36` 冲突 0、`E37` 15 项一致、`E38` 三个探针在阈值内、`E16x` 差异 0）；`--catalog` 出处 309 个 ID、清单 309 个 ID，一致。
  - `impact_scan` PREV → CUR：`文件：当前树 3459 个；可比 3459 个；只在当前有 0；只在基准有 0；内容不同 0`；`结果：相同 3459；新增拒绝 0；新增接受 0；其他诊断变化 0`。`skip_gate --census` 四类计数两边相同（reported 92 / 2、gated 37 / 1、external 126 / 77、capability 65 / 0）。
  - `patch_census`（CUR 对 PREV）：`**合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9`，各列无增减；`decl_check.ts` 行 `4 / 2 / 4 / 134 / 25 / 0 / 6`，新文件 `type_utils` `1 / 1 / 0 / 4 / 7`、`impl_pat` `0 / 0 / 0 / 1 / 2`、`decl_index` `0 / 0 / 0 / 4 / 0`、`codes` 全 0，与设计卡 §5.1 的模拟一致。
  - **等价性核对：** `等价性核对：相同 382 / 不同 0（本段位置变动 131 个，其余原地未动）（其中 9 项仅补了只读标注）`。
- **防线清单（本段适用项）：**
  - `FC-1`：`grep -rnE 'export\s*(\*|\{)[^;]*from'` 对 `decl_check.ts` 与 `decl_check/` 匹配 0 行；顶层符号唯一性脚本 `DUPLICATES=0`。
  - `FC-2`、`FC-4`、`FC-5`：第 2 段起适用（本段没有 `dc`、没有闭包搬迁）。
  - `FC-3`：`E37` 扫描 15 项 / 登记 15 项一致；本段新增模块的顶层容器都带只读标注（9 项补标注，`FIX` 原有 `as const`），无模块级 `let`（`codes.ts` 等四个文件 `grep '^let '` 为 0）。
  - `FC-6`：探针目录五个文件在 `cur_p1b` 上诊断与设计卡 §8.1 表逐条相同（`inv` 2 条 `E0515`，`fnv` / `impl` 零诊断，`invbad` / `fnbad` 各 2 条 `E0515`）。
  - `FC-7`：`impact_scan` 四类差异 0；`skip_gate --census` 四类计数相同。
  - `FC-8`：本段四个模块的 import 方向 `impl_pat → type_utils`、`decl_index → impl_pat、type_utils`、`codes`、`type_utils` 无 import，没有上行边。
  - `FC-9`：`E38`：`opt16 0.27 秒、add500 0.46 秒、meth400 1.18 秒`（阈值 3 / 2 / 5 秒；`0caf49ce` 上 0.25 / 0.46 / 1.30）。
  - `FC-10`：见上。
- **撤回变异（对脚本本身，导出副本上每刀改一处）：**

| 刀 | 改动 | 结果 |
| :-- | :-- | :-- |
| 1 | `decl_index.ts` 的 `implInstOf` 里一处 `===` 改 `!==` | 等价性核对 `相同 381 / 不同 1`，列出 `implInstOf` 与首个不同行 |
| 2 | 在 `decl_check.ts` 里复制一份 `E0112` 定义 | 顶层符号唯一性脚本 `DUP E0112 … DUPLICATES=1` |
| 3 | `type_utils.ts` 的 `INT_BYTES` 里 `i8: 1` 改 `i8: 2`（带补标注的符号） | 等价性核对 `相同 381 / 不同 1`（补标注的豁免没有掩盖值的变化） |

  基线与恢复后无红（上面的门禁就是在未改动的 `cur_p1b` 上跑的）。
- **没做 / 留到后面：** `NULL_ARG_FIX`（`codes.ts`）与 `type_utils.ts` 里来自闭包的 13 个内部符号，要等第 2 段（需要 `dc`）；等价性脚本的 `dc` 还原规则、codemod 的闭包内部搬迁与 `dc` 改写、清单里的共享绑定表与 `<main>` 执行块表，第 2 段补，到时再附 `tools/` 的改动。
- **顺带发现：** 无新增。

## 请验收线判断（第 1 段）

1. 等价性脚本对“补只读标注”的 9 项去掉类型标注比较，并在输出里单独计数，是否接受（这是设计卡 §6.0 三类允许差异之外的第四类，有清单、有计数）。
2. `m3` 的 `FIX` 更正（10 项 → 9 项）。
3. 脚本在真实搬迁上的效果：`plan` / `apply` 一次成型，`tsc` 红的 14 条里只有“手改”与“清单修正”两类，没有搬迁逻辑错误；入口 import 回灌与目标模块 import 头都是脚本生成。

第 1 段做完，**按交接单在此停下**，等验收线核对 codemod 与等价性脚本后再做第 2 段。

## 第 2 段：DeclCheckCtx 与闭包内符号搬出（提交 `987ea1a1`；起点 `0857207e`）

- **环境：** `Linux 7.0.0-43-generic aarch64`、`node v26.12.1`、`tsc 5.9.2`。`PREV` = `0857207e` 的 `git archive`，`CUR` = 工作树的导出副本。
- **做了什么：**
  - **codemod 扩展：** `tools/decl_split.ts` 加闭包内部符号搬迁、`dc` 改写（共享绑定 → `dc.<分组>.<字段>`、需要 `dc` 的调用加首位实参、签名加首位形参）、配方入口函数、`createDeclCheckCtx` 生成；`decl_split_manifest.ts` 加 `MODULE_LAYER`、`SHARED`（30 个叶字段）、`ALIASES`、`RENAME_LOCAL`、`RECIPES`、`FACTORY_MAINS`。
  - **搬迁：** `node tools/decl_split.ts apply --segment 2` 搬 98 条声明 + 4 个配方入口（`checkAliasCycles`、`initCtfe`、`checkErrorDeclsAndTypeTree`、`checkConstDecls`）+ 工厂：`context.ts`（46 条 + 接口 + 工厂，672 行）、`ctfe.ts`（20 条，707 行）、`bounds.ts`（23 条，853 行）、`type_utils.ts`（+13 条，563 行）、`codes.ts`（+`NULL_ARG_FIX`，201 行）。入口 `decl_check.ts` 8,978 → 6,936 行，闭包 `checkDeclRules` 6,361 行。
  - **共享绑定：** 30 个叶字段（`in` 13、`ledger` 9、`state` 6、`cache` 2）一次切到 `dc.*`，闭包里不留任何镜像变量：`checkDeclRules` 函数体 `let` 声明数 **0**（`FC-2`），唯一的状态容器是 `const dc = createDeclCheckCtx(file, blueprints, priorDiags, declRefs, pkgLabels)`。
- **先红 / 后绿：** `plan` 先列清单；`apply` 在工作副本上迭代到 `tsc` 0 错误，再在真实树上跑一次。中间暴露并处理的问题（都是脚本或清单的问题，不是搬迁逻辑错误）：非调用引用 `tyNoteKey` 等被误报（脚本把根语句内部的局部形参当成对条目的引用）、`generics` / `seen` 没有归属（改为配方内部定义）、`context.ts` 缺类型 import（补清单）、同目录兄弟 import 被当成外部 import 导致自引用（改为按兄弟处理）、与 `dc` 同名的既有局部变量（改名 `dcast`）、`diag` 回调包装丢了可选形参（补原类型标注）。偏离与补充见设计卡 §6.1，共 10 条，**请验收线逐条看**。
- **门禁（在导出副本 `cur_p2` 上）：**
  - `tsc` 0 错误；`regress --full --with-cli` **39 / 39**（`E9` 通过、`E16` 1674 条 run 1618 / 1618、`E19` tsc 0 错误、`E23` 差分干净 365 / 未验证 126 / 缺陷 0·0、`E24` 缺陷 0·0、`E31` 20 passed、`E34` capability 跳过 0、`E36` 冲突 0、`E37` 15 项一致、`E38` 在阈值内、`E16x` 含逐条起进程 6 遍差异 0）；`--catalog` 309 / 309 一致。
  - `impact_scan` PREV → CUR：`文件：当前树 3459 个；可比 3459 个；只在当前有 0；只在基准有 0；内容不同 0`；`结果：相同 3459；新增拒绝 0；新增接受 0；其他诊断变化 0`。`skip_gate --census` 四类计数两边相同。
  - `patch_census`（CUR 对 PREV）：`**合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9`，各列无增减；`decl_check.ts` `4 / 2 / 0 / 124 / 15 / 0 / 6`，`context.ts` `T=4 R=7 W=1`、`ctfe.ts` `R=2 W=6`、`bounds.ts` `R=1 W=3`，与设计卡 §5.1 的模拟一致。
  - **等价性核对：** `等价性核对：相同 389 / 不同 0（本段位置变动 99 个符号，另核对配方 / 工厂 / 余下执行块 7 项，其余原地未动）（其中 3 项仅补了只读标注）（含回调包装还原 5 处）`。`--segment 2` 还核对：4 个配方入口的函数体 = 原语句按序拼接；`createDeclCheckCtx` 的声明与执行块 = 旧闭包里对应语句，返回对象 30 个叶字段与清单一一对应；闭包里余下的 13 个执行块与旧侧逐个对应。
- **防线清单（本段适用项）：**
  - `FC-1`：`grep -rnE 'export\s*(\*|\{)[^;]*from'` 匹配 0 行；`DUPLICATES=0`。
  - `FC-2`：闭包函数体 `let` 声明 0（上面）。
  - `FC-3`：`E37` 15 / 15；`decl_check/*.ts` 里没有模块级 `let`；本段补标注 3 项。
  - `FC-4`：`context.ts` 四个接口的叶字段 13 + 9 + 6 + 2 = **30**（≤ 32），函数类型字段 0 个。
  - `FC-5`：本段没搬 `probeGuard`（第 4 段）；写入仍只经 `effect`；`E31`（`probeInvariantCheck` 自检）与 `E36` 冲突 0 通过。
  - `FC-6`：`dc.state` 的 23 个赋值点（`git grep 'dc\.state\.[A-Za-z]* = '`）与旧侧逐一对应，等价性核对覆盖；`StructDecl` 不变式处仍不对 `activeCandidateSets` 赋值；探针目录五个文件诊断不变（`impact_scan` 0 差异）。
  - `FC-7`：`impact_scan` 四类 0；`skip_gate --census` 相同。
  - `FC-8`：`decl_check/*.ts` 之间 15 条 import 边，按 `MODULE_LAYER` 全部指向更低的层，上行 0。
  - `FC-9`：单独连跑三遍，基线 `opt16 0.26 / 0.27 / 0.26、add500 0.45 / 0.45 / 0.45、meth400 1.25 / 1.12 / 1.20`，本段 `0.25 / 0.25 / 0.25、0.44 / 0.46 / 0.45、1.21 / 1.21 / 1.23`（并发跑其它门禁时偶发超阈值，见 §6.1 第 10 条）。
  - `FC-10`：见上。
- **撤回变异（导出副本上每刀改一处；等价性核对 `--segment 2`）：**

| 刀 | 改动 | 结果 |
| :-- | :-- | :-- |
| a | `walkTypes` 里还原 `activeCandidateSets` 写成 `curSets` | 不同 2（`walkTypes` 与配方入口各一条） |
| b | `evalConstDeclByKey` 里 `reportedConstCycles` 换成 `assocOverlap` | 不同 1 |
| c | 工厂里 `constValCache` 初始化多一项 | 不同 1（`createDeclCheckCtx` 的声明与执行块第 6 条） |
| d | 返回对象里 `assocAmbig` 的值换成 `assocOverlap` | 不同 1（返回对象字段） |
| e | 闭包里余下的 `if (probeInvariantCheck.on)` 取反 | 不同 1（余下执行块第 12 条） |
| f | `stmtCheck` 的围栏分支删掉 `finally` 里的 `ctx` 还原 | 等价性核对 不同 1；**`regress` 39 / 39 全绿、`spec_corpus` 1618 / 1618 全绿——没有任何用例覆盖这条还原，只有等价性核对抓得到** |

  基线与恢复后无红（上面的门禁就是在未改动的 `cur_p2` 上跑的）。`FC-6` 的“成对恢复”由此只能靠等价性核对守，是本任务里这个脚本不可省的原因。
- **没做 / 留到后面：** 第 3～5 段；`probeGuard` 监控列表对 `dc.ledger` 9 项的核对（第 4 段随 `probe_guard.ts` 一起做）。
- **顺带发现：** 无新增（`D205` 之外）。

## 请验收线判断（第 2 段）

1. 设计卡 §6.1 的 10 条偏离，尤其第 1 条（`dc` 形参只给需要的函数，`effect` 不带 `dc`）、第 3 条（`ConstVal` 放 `context.ts`）、第 4 条（`walkTypes` 嵌套在入口函数里）、第 7 条（预扫与 `moduleGated` 提前到构造时执行，`skip_audit` 事件次序变化）。
2. 等价性脚本新增的几类还原（回调包装、`ALIASES`、`RENAME_LOCAL`、单层转发箭头两侧都还原）是否接受；其中“单层转发箭头两侧都还原”是为了让原有手写的 `(it) => f(it)` 与新侧 `(it) => f(dc, it)` 可比，副作用是旧代码里这种箭头与直接传函数名视为相同。
3. 从第 3 段起 codemod 的新增逻辑会越来越少（本段已把闭包内部搬迁、dc 改写、配方、工厂做齐）。

第 2 段做完，按交接单“第 2～5 段可以连续做”接着做了第 3～5 段（见下）。

## 第 3 段：字面量 / 兼容 / 算符层（提交 `5502ca0a`；起点 `2125204b`——第 2 段日志计数更正提交，`compiler/` 树同 `987ea1a1`）

- **做了什么：** `apply --segment 3` 搬 46 条声明：`operators.ts`（12，538 行）、`literals.ts`（15，269 行）、`compat.ts`（19，497 行，含 `derefOf`）。需要 `dc` 的函数 32 个，其余为纯函数与常量。入口 `decl_check.ts` 6,937 → 5,755 行。
- **codemod / 等价性脚本的改动（都是第 2 段之后闭包里已有 `dc` 引起的）：** ① 闭包里的 `const dc` 符号也算“碰共享状态”（引用它的函数需要 `dc`），但不再改写；② `const dc = createDeclCheckCtx(…)` 与对它的 import 不重复生成、不被当“无人使用”删掉；③ 与 `dc` 同名局部变量的改名只对真正的局部变量生效；④ 等价性脚本两侧都做 `dc` 还原，旧侧在“函数里有名为 `dc` 的局部变量”（第 2 段之前的 `dynDowncast` 结果）时先改名 `dcast` 再比较；⑤ 配方 / 工厂核对只在有配方的段做。第 3 段第一次 `apply` 暴露了 ②③（`dc` 被改写成 `dcast`、`const dc` 里的实参被当共享绑定改写，`tsc` 30 条 `Cannot find name 'dc'`），从上一段副本恢复后修脚本重跑，`tsc` 0 错误。
- **门禁（`cur_p3`，`PREV` = `2125204b` 的 `git archive`）：** `tsc` 0；`regress --full` 39 / 39；`--catalog` 309 / 309；`impact_scan` 3459 可比、四类 0；`skip_gate --census` 相同；`patch_census` 合计 `51 / 22 / 6 / 271 / 103 / 36 / 9` 无增减；等价性核对 `相同 383 / 不同 0（本段位置变动 46 个符号，另核对配方 / 工厂 / 余下执行块 1 项…含回调包装还原 4 处）`；`DUPLICATES=0`；`export … from` 0 行；闭包 `let` 0；`decl_check/*.ts` 内 import 边 30 条无上行；`E38` 单独连跑三遍无退化（基线 `add500` 0.46 / 0.45 / 0.46，本段 0.64 / 0.44 / 0.45——第一遍的 `add500 0.64` 是单次抖动（同一遍里其它两项正常，阈值 2 秒，其余两遍回到 0.44～0.45））。
- **撤回变异：** `opCallOf` 里一处 `===` 改 `!==` → 不同 1；`literals.ts` 里一处 `expandTypeAlias(dc, …)` 的实参 `dc` 换成别的 → 不同 1。

## 第 4 段：调用签名 / 定型 / 可证性 / 模式层（提交 `f200a05f`；起点 `5502ca0a`）

- **做了什么：** `apply --segment 4` 搬 67 条声明：`synth.ts`（28，828 行，含 `tyWriteAudit`）、`call_sig.ts`（20，960 行）、`unprovable.ts`（7，316 行）、`probe_guard.ts`（4，69 行，含 `probeInvariantCheck`）、`member_access.ts`（2，280 行）、`patterns.ts`（6，474 行）。需要 `dc` 的函数 63 个。`tools/ty_audit.ts` 与 `tests/core/typed_core_tests.ts` 的 import 改到 `synth.ts` / `probe_guard.ts`（设计卡 §4.2，手改）。入口 5,755 → 3,000 行。清单加 `ALLOWED_UPWARD`：`call_sig → synth` 是唯一允许的上行 import。
- **门禁（`cur_p4`）：** `tsc` 0；`regress --full` 39 / 39；`--catalog` 一致；`impact_scan` 四类 0；`skip_gate --census` 相同；`patch_census` 合计无增减（`synth.ts` `S=3 F=1 R=12 W=3`，`unprovable.ts` `R=8 W=2`，`patterns.ts` `R=3 W=3`，与设计卡 §5.1 一致）；等价性核对 `相同 383 / 不同 0（本段位置变动 67 个符号…含回调包装还原 4 处）`；`DUPLICATES=0`；import 边 79 条，除 `call_sig → synth` 外无上行；`E36`（`ty_audit --gate`，改了 import）冲突 0；`E31`（`probeInvariantCheck` 自检）20 passed；`E38` 单独连跑 `0.24～0.29 / 0.43～0.48 / 1.15～1.27`。
- **`FC-5` 核对：** `probe_guard.ts` 的 `probeGuard` 里 `dc.ledger` 的九个字段（`out`、`callInst`、`ctorInst`、`assocAmbig`、`assocOverlap`、`typeIdEntries`、`gatedPending`、`reportedConstCycles`、`instUndet`）各至少出现一次（`instUndet` 三次：快照 + 比对），`dc.state.newStackOperand` 出现两次。
- **撤回变异：** `probeGuard` 里 `gatedPending` 换成 `assocOverlap`、`checkFieldAccess` 一处 `===` 改 `!==`、`checkExhaustive` 一处 `===` 改 `!==`、`synthRaw` 里 `sigOf(dc, …)` 的 `dc` 换成别的 → 各不同 1。

## 第 5 段：check / decl_rules 拆出与收官（提交 `4538fb39`；起点 `f200a05f`）

- **做了什么：** `apply --segment 5` 搬 36 条声明 + 4 个配方入口：`check.ts`（18，2,127 行）、`decl_rules.ts`（22 条声明含 `checkTraitImpl` 及关系域辅助，781 行），入口函数 `checkModulePairing(dc, fileStem)`、`registerNominalTypeIds(dc)`、`checkTopDecls(dc)`（`seenOperators` / `seenTraitImpls` / `seenEqSources` 作为它的内部定义）、`settleModuleChecks(dc)`（`undetSeen` / `reportUndet` 内部定义）。配方加 `params`（`fileStem` 原样转发）。`decl_check.ts` 收口为 **131 行**：`typedCore`、`checkPackageImplOverlap`、`checkDeclRules`（`const dc = createDeclCheckCtx(…)` 在 `:118`，之后九行调用 + `return dc.ledger.out`）。新增 `tools/decl_split_tidy.ts` 删入口里无人使用的 import 说明符（删 1 个）。架构图纸 §1、§2.4、§3 同步（`docs/rules/compiler_architecture_guide.md`，§2.4 改为模块表，行号取自最终树）。
- **中途处理：** `E37` 第一次红：`check.ts#INT_SET` 未登记——`INT_SET` 声明成 `CandSet`（`ReadonlyMap` 的类型别名），`state_scan.ts` 的 `declaredReadonly` 只认 `ReadonlyMap` 等名字、不认别名。补标注 `ReadonlyMap<string, TypeExpr>`（`FC-3`），清单 `ANNOTATE` 加这一项，`E37` 15 / 15。**`FC-3` 当时在 §2.3 第 III 组写的“`INT_SET` 已是 `: CandSet` = `ReadonlyMap`”不够：别名不算。**
- **等价性脚本补强：** 补“闭包里的执行次序”核对（旧侧把每个配方的各部分折成“在 `at` 处调一次入口”，工厂拿走的执行块不留，其余执行块各自规范化，与新侧闭包的语句序列逐项对照）。起因：第 5 段撤回变异里“交换 `checkConstDecls` 与 `registerNominalTypeIds` 的调用次序”最初没被抓到；补强后红（`调用 checkConstDecls` ≠ `调用 registerNominalTypeIds`），第 2～5 段各自的 `PREV` / `CUR` 重跑仍是不同 0。
- **门禁（`cur_p5b`，最终树）：**
  - `tsc` 0；`regress --full` 39 / 39，`regress --full --with-cli` 39 / 39（`E16x` 含逐条起进程 6 遍差异 0）；`--catalog` 309 / 309。
  - `impact_scan` **对上一段（`f200a05f`）与对拆分前 `0caf49ce` 各一遍，都是**：`文件：当前树 3459 个；可比 3459 个；只在当前有 0；只在基准有 0；内容不同 0`；`结果：相同 3459；新增拒绝 0；新增接受 0；其他诊断变化 0`。
  - `patch_census` 对 `0caf49ce`：`**合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9`，与拆分前逐列相同；`decl_check.ts` 本身 `0 / 0 / 0 / 3 / 0 / 0 / 0`（`R=3` 是文件头与 `checkPackageImplOverlap` 里的三条注释：`R6-F1`、`R7-B4`、`R9`，不是修复轮次）；各模块的分布与设计卡 §5.1 的模拟一致（`check.ts` `R=42 W=2 G=5`，`decl_rules.ts` `R=10 G=1`）。
  - `skip_gate --census`：四类计数与 `0caf49ce` 相同（reported 92 / 2、gated 37 / 1、external 126 / 77、capability 65 / 0）。
  - **新种子 `fuzz --n 3000 --seed 20262611`：** `差分：接受 389（干净 292，未验证 97，健全性缺陷 0（内存）/ 0（类型））；拒绝 1955…`；`R5b` 0。
  - 等价性核对（第 5 段，`PREV` = `f200a05f`）：`相同 387 / 不同 0（本段位置变动 37 个符号，另核对配方 / 工厂 / 余下执行块 5 项，其余原地未动）（其中 1 项仅补了只读标注）（含回调包装还原 4 处）`。
  - `DUPLICATES=0`；`grep -rnE 'export\s*(\*|\{)[^;]*from'` 0 行；闭包 `let` 0，闭包函数体 24 行；`decl_check/*.ts` import 边 106 条，除 `call_sig → synth` 外无上行；`E38` 单独连跑三遍基线 / 终点 `add500 0.45～0.47 / 0.45～0.47`、`meth400 1.11～1.28 / 1.12～1.27`（`E38` 在 `regress` 里 `1.4 秒` 通过）；`E36` 冲突 0；`E37` 15 / 15。
- **撤回变异（`PREV` = `f200a05f`）：** `settleModuleChecks` 里 `gatedPending` 换成 `assocOverlap`、`checkRules` 一处 `===` 改 `!==`、入口里交换 `checkConstDecls` 与 `registerNominalTypeIds` 的调用次序 → 各不同 1（第三刀要靠上面补的次序核对）。

## 防线清单逐号回填（终点：最终树 `4538fb39`）

| 防线 | 结论与证据 |
| :-- | :-- |
| `FC-1` 零转发层、零重复定义 | `grep -rnE 'export\s*(\*|\{)[^;]*from' compiler/src/verify/decl_check.ts compiler/src/verify/decl_check/` 匹配 0 行；顶层符号唯一性脚本 `DUPLICATES=0`（各段回填见上） |
| `FC-2` 零同步桥接 | `checkDeclRules` 函数体 `let` 声明 0；唯一状态容器是 `decl_check.ts:118` 的 `const dc = createDeclCheckCtx(…)`；函数体共 24 行 |
| `FC-3` 零新增模块级可变状态 | `E37` 扫描 15 项 / 登记 15 项（复位 12、豁免 3）一致；`decl_check/*.ts` 无模块级 `let`；补只读标注 13 项（第 1 段 9 项、第 2 段 3 项、第 5 段 `INT_SET`），`FIX` 原有 `as const`；`tyWriteAudit`（`synth.ts`）、`probeInvariantCheck`（`probe_guard.ts:11`）仍是只读容器壳 |
| `FC-4` `DeclCheckCtx` 不成杂物袋 | `context.ts` `:34` `DeclCheckInputs` 13、`:51` `DeclCheckLedger` 9、`:64` `DeclCheckState` 6、`:74` `DeclCheckCache` 2，叶字段共 30（≤ 32），函数类型字段 0；`:79` `DeclCheckCtx` 只有 `in` / `ledger` / `state` / `cache` 四个 |
| `FC-5` 探阶段纯性零退化 | 写入只经 `effect`（`context.ts:284`，`effect(apply)` 不带 `dc`，见设计卡 §6.1 第 1 条）；`probe_guard.ts:31` `probeGuard` 监控 `dc.ledger` 九项与 `newStackOperand`；`E31` 20 passed、`E36` 冲突 0 |
| `FC-6` 栈式状态成对恢复 | `dc.state` 赋值点 26 处（`context.ts:627`、`decl_rules.ts:310/319/330/331/399/408/648/650`、`bounds.ts:811/836`、`synth.ts:179–180`、`check.ts:1319/1328/1338/1346/1362/1363/1636/1640/2104–2105`），保存 / 恢复成对，`try … finally` 保留在 `synth.ts:180`、`:248`、`check.ts:1639`、`:2105`；等价性核对覆盖每个函数体；`StructDecl` `invariant` 处（`decl_rules.ts:399`–`:408`）仍只切 `ctx`、不赋值 `activeCandidateSets`；探针目录五个文件在最终树上诊断与设计卡 §8.1 表相同（`inv` 2 条 `E0515`，`fnv` / `impl` 零诊断，`invbad` / `fnbad` 各 2 条 `E0515`） |
| `FC-7` 行为与诊断次序不变 | 对 `0caf49ce` 的端到端 `impact_scan` 四类 0；`skip_gate --census` 四类计数相同；新种子 `fuzz` 缺陷 0 / 0 |
| `FC-8` 模块依赖方向 | `decl_check/*.ts` 内部 import 边 106 条，按 `MODULE_LAYER` 全部指向更低的层，唯一上行 `call_sig.ts:47`（`import { synth, shellArmEnv } from "./synth.ts"`）对 `synth.ts:42`（`import { candConstDecl, memberTyOf, sigOf, elemOf } from "./call_sig.ts"`）；两文件顶层都没有加载期对方函数的调用（`E16` / `regress` 能起来即证明无 TDZ） |
| `FC-9` 检查耗时 | `dc` 全程单对象引用传参（`grep -E '\.\.\.dc([^.A-Za-z_]|$)'` 0 处；`{ ...dc.state.ctx, … }` 是原代码对 `ctx` 的展开，不是展开 `dc`）；`E38` 见上，量级无退化 |
| `FC-10` 搬迁机械等价 | 每段 `等价性核对：相同 N / 不同 0`（原样见各段）；最后一段 `相同 387 / 不同 0` |

## 补遗：验收线第 1 段核对报告的 `S1`～`S3`（我在做完第 5 段后才读到，现已补齐）

验收线在第 1 段核对报告（`docs/tests/2026-11-19_decl_split_seg1_check.md`，提交 `fbcd5ec7`）里要求：**第 2 段开工前**等价性脚本先补 `S1`～`S3`，补完并附撤回变异结果后可直接进第 2 段。我收到用户“已验收，继续第 2 段”后没有去读这份报告，直接开工，**第 2～5 段是在没补 `S1`～`S3` 的脚本上做的**——这是我的疏漏，不是报告没写清楚。第 5 段做完整理防线清单时才发现（看 `git log` 里有验收线的提交），随即补齐，并用补强后的脚本把第 1～5 段全部重新核对了一遍。

- **`S1` 执行块覆盖：** 执行块的覆盖其实第 2 段起已有（配方、工厂、余下执行块、执行次序，见第 5 段“等价性脚本补强”），这次把它改成不带 `--segment` 也始终开启（没有段号时只是没有配方 / 工厂），所以第 1 段的 `typedCore.add(file)` 之类 20 段执行块也在比较范围内；没有进清单的执行语句（新侧多出来的、旧侧少掉的）因为语句数 / 次序对不上算“不同”。
- **`S2` 绑定等价：** 对每个被比较的符号、每个配方入口、工厂、余下执行块，用 `TypeChecker`（每棵树各建一个 `ts.Program`）把其中每个非局部标识符解析到“原始声明”：清单里的符号 → `sym:名字`（旧侧经 `ALIASES` 映射）；外部模块导出 → `ext:<相对路径>#名字`；全局 → `global:名字`；新旧两侧按出现次序逐个对照。局部变量、共享绑定、`dc` 本身、`dc` 形参的类型标注、补只读标注的变量声明的类型标注不在此列（共享绑定由 `dc` 还原那一步按清单核对）。**脚本自己的两处错误都被这一步暴露后修掉：** 判断“局部”时只比了字符位置没比文件（库声明的位置恰好落进根节点范围会被当局部），`dc` / `normalize` 的改名还原只在旧侧做（第 1 段新旧两侧都是旧写法）。
- **`S3` 反向覆盖：** `--prev` 与 `--cur` 两棵树里每个顶层声明、闭包内部声明、配方 / 工厂入口里的直接声明，都必须在清单里（清单符号、配方入口与配方 `decl` 部分、`createDeclCheckCtx`、`DeclCheck*` 接口、共享绑定声明名、`ALIASES`、`dc`、`notes`、`checkDeclRules`）；清单外多出的声明算“不同”。
- **补强后第 1～5 段各自的 `PREV` / `CUR` 重跑（原样）：**

| 段 | 输出 |
| :-- | :-- |
| 1（`PREV` = `0caf49ce`） | 等价性核对：相同 383 / 不同 0（本段位置变动 131 个符号，另核对配方 / 工厂 / 执行次序 1 项，其余原地未动；绑定等价 383 项；清单覆盖 830 个声明）（其中 9 项仅补了只读标注） |
| 2 | 等价性核对：相同 389 / 不同 0（本段位置变动 99 个符号，另核对配方 / 工厂 / 执行次序 7 项，其余原地未动；绑定等价 388 项；清单覆盖 840 个声明）（其中 3 项仅补了只读标注）（含回调包装还原 5 处） |
| 3 | 等价性核对：相同 383 / 不同 0（本段位置变动 46 个符号，另核对配方 / 工厂 / 执行次序 1 项，其余原地未动；绑定等价 383 项；清单覆盖 850 个声明）（含回调包装还原 4 处） |
| 4 | 等价性核对：相同 383 / 不同 0（本段位置变动 67 个符号，另核对配方 / 工厂 / 执行次序 1 项，其余原地未动；绑定等价 383 项；清单覆盖 850 个声明）（含回调包装还原 4 处） |
| 5 | 等价性核对：相同 387 / 不同 0（本段位置变动 37 个符号，另核对配方 / 工厂 / 执行次序 5 项，其余原地未动；绑定等价 387 项；清单覆盖 854 个声明）（其中 1 项仅补了只读标注）（含回调包装还原 4 处） |

- **验收线要求重做的三刀（最终树 `4538fb39` 的导出副本上，`PREV` = `f200a05f`，第 5 段）：**

| 刀 | 改动 | 结果 |
| :-- | :-- | :-- |
| `E2` | `decl_check.ts` 里 `typedCore.add(dc.in.file);` 后追加一句 `void 0;` | 不同 1：`闭包里的执行次序（配方入口调用 + 余下执行块）：语句数不同（--prev 10，--cur 11）` |
| `E3` | `bounds.ts` 把 `keyOf` 改从另一个文件里同名同签名的函数导入 | 不同 3（`bounds.ts` 里用到 `keyOf` 的 `substCand` 等符号）：`keyOf→sym:keyOf` ≠ `keyOf→ext:src/verify/shadow_keyof.ts#keyOf` |
| 清单外新增函数 | `literals.ts` 末尾加 `export const sneaky = (): number => 1;` | 不同 1：`清单外的声明 sneaky（--cur：src/verify/decl_check/literals.ts，top）` |

  基线与恢复后无红（上面的第 5 段输出就是在未改动的最终树上跑的）。`tsc` 0 错误。
- **对设计卡：** §6.0 (b) 补第 4～6 条（`S1`～`S3`），`FC-10` 的判据同步（见设计卡）。

## 最终规模

`decl_check.ts` 10,281 行 → 131 行；`decl_check/` 18 个模块共 11,062 行（`check.ts` 2,127、`call_sig.ts` 960、`bounds.ts` 853、`synth.ts` 828、`decl_rules.ts` 781、`context.ts` 672、`ctfe.ts` 707、`decl_index.ts` 605、`type_utils.ts` 563、`operators.ts` 538、`compat.ts` 497、`patterns.ts` 474、`impl_pat.ts` 322、`unprovable.ts` 316、`member_access.ts` 280、`literals.ts` 269、`codes.ts` 201、`probe_guard.ts` 69）。设计卡估的 `check.ts` ~1,890 行，实际 2,127 行（仍低于 `gen.ts` 的 3,800 行）。

## 请验收线判断（第 3～5 段与总体）

1. 设计卡 §6.1 的 10 条偏离（第 2 段已列）；其中第 7 条（预扫与 `moduleGated` 提前到构造时执行、`skip_audit` 事件次序变化）在最终树上仍成立，`impact_scan` 与 `fuzz` 都无差异。
2. 等价性脚本的几类还原：回调包装、`ALIASES`、`RENAME_LOCAL`、单层转发箭头两侧还原、`ANNOTATE`（13 项，单独计数）、配方 / 工厂 / 执行次序核对。`regress` 与 `spec_corpus` 抓不到的错（第 2 段 `stmtCheck` 的 `ctx` 还原、第 5 段入口调用次序）只有这个脚本抓得到。
3. `INT_SET` 的 `ReadonlyMap` 标注（`state_scan` 不认类型别名）：是否另开台账让 `declaredReadonly` 认别名，由验收线定。
4. `m4` 探针的结论（`invariant` 里类型集候选被当成不满足）仍建议登记台账。
5. 手改只有三类：`gen.ts` import（第 1 段）、`ty_audit.ts` / `typed_core_tests.ts` import（第 4 段）、`INT_SET` 标注（第 5 段，清单里同步记了）。`docs/rules/compiler_architecture_guide.md` 是文档，按设计卡 §5.2 在第 5 段改。
