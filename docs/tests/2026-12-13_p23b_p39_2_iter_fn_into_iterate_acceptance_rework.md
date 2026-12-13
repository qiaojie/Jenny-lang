# 返工复核报告：`T-20261214-p23b-p39-2-iter-fn-into-iterate`（`P-23b v1.2` + `P39-2`，返工轮 1）

- **验收线**：`claude-acceptance`（编排模式 `ACCEPTING` 复核，2026-12-14）
- **验收对象**：`d52b3d39`（merge-base `8cf01e03`，共改 197 个文件）。返工代码提交是 `5d66cdb5c`。验收 worktree 起点 `ce365d2d` 只比 `d52b3d39` 多了主控登记 fuzz 种子的那一笔
- **首轮报告**：[`2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md`](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md)
- **基线对照**：只读副本 `/tmp/jenny_orch_export_B3cvK5`（merge-base）。首轮待验树另从 `673c5b5a` 导出到 `/tmp/jacc_r1` 作对照，已删除
- **结论**：**退回返工**。首轮的 F1、F2、F3 都已根本修复，撤回变异全部被击杀，首轮 52 个探针全绿。复核轮新增的跨模块留出探针 `m08` 又发现 1 处 C99 多 TU 编译失败（F4）：它是首轮就存在、本单范围内、失败关闭的缺陷，不是健全性缺陷，根因清晰，可以局部修复。

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 50/50（复用 PREFLIGHT `7fb915fc` 的分项；`E16x --full` 本次实跑通过：5 遍加 CLI 16 条，差异 0）。E31 从 21 项变为 22 项，多出的是 F3 新增断言 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`，与首轮相同，返工没有新增补丁类标记 |
| `impact_scan` | 可比文件 9992 个，预测外变化 0 处 |
| 新种子 fuzz `372486004` | 退出码 0；健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `--gc-fault` `372486005` | 退出码 0；健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`）；`E42` 通过，`formal_lags=0` |

实施方在返工汇总里报的数字（`c99_diff --full` failed=0、T20 10/10、typed_core 22/22、52/52 探针）与主控事实对得上。返工触及了 `jenny_cli.ts`，属于 `E16X_FULL_TRIGGERS`，主控已自动升档到 `regress --full`，口径正确。

## 2. 首轮必改项逐项复核

| 项 | 返工修法 | 修法性质 | 复核实测 |
| :--- | :--- | :--- | :--- |
| F1：jrt m=1 直联路径没有切换展开栈 | `gen.ts` 在发射调用方循环体期间，把 `iterExpandStack` 截断到调用方入栈时的长度 `callerIterStackLen`，`finally` 里还原；同时删掉了把外层 `inIterBody` 清零的写法 | **根本**：与 scopes / loops 的切换方式一致，单一入口 | `h13` / `h17` / `h18` 转绿；复核新增 `h19`（m=1 → m=2 → m=1 → m=1 混合链配合 break / continue :outer）、`h20`（委托链中途 return / `?`）、`h21`（截断后重入同一 iter fn）全部双端一致、零活块；撤回变异 MF 被 `T20_9` 击杀 |
| F2：`all_fns` 驱动没有排除 iter fn | C99 `context.ts` 种子枚举、`emitAllFnsEntry` 两处，`jenny_cli.ts` 的 `run --all`，以及 `c99_diff.ts` 三处候选枚举，统一加上 `!isIter` | **根本**：依据 R01 §6.2.2 第 1 条（iter 调用不是值），所有驱动入口同口径处理 | `h08` 转绿；真实 CLI 入口实测：两个后端对含自由 iter fn 的文件跑 `run --all`，退出码都是 0（C99 输出 `SUMMARY pass=1`）。撤回变异 MG（只撤 C99 两处）、MH（只撤 CLI）分别被 `T20_10` 击杀。另 grep `src` / `tools` 下其余“带体 FnDecl 枚举”，都是分析遍，不是驱动入口，无需排除 |
| F3：`tyCoverageGaps` 缺锁 | `T20_8` 与 `typed_core_tests.ts` #21 人为清空隐式源节点的 `ty`，断言能检出缺口，同时断言显式 iter 调用的 CallExpr 仍被豁免 | 测试加固 | 撤回变异 MA2（与首轮 MA 相同的撤回）被 `T20_8` 击杀（“应检出 1 个缺口，实得 0”），`typed_core_tests.ts` 退出码 1 |

## 3. 撤回变异（临时副本 `/tmp/jacc_mut2`，做完已删）

| 编号 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| MA2 | `ty_coverage.ts` 恢复为所有 `iterFn` 一律豁免 | ✅ 击杀（T20_8，typed_core #21） |
| MF | `gen.ts` 截断位置改成当前栈长度，相当于不截断 | ✅ 击杀（T20_9：jrt unrunnable） |
| MG | C99 `context.ts` 与 `emitAllFnsEntry` 两处去掉 `!isIter` | ✅ 击杀（T20_10：C_COMPILE_FAILED） |
| MH | `jenny_cli.ts` 的 `run --all` 去掉 `!isIter` | ✅ 击杀（T20_10：jrt `--all` 失败） |

## 4. 留出探针（复核轮补充，与首轮同目录）

目录：[`2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/`](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/README.md)。复核轮新增 4 个：`h19`、`h20`、`h21`、`m08_cross_module_delegate`。

**实测（待验 `d52b3d39` 导出副本）：56 个通过 55 个。** 首轮 52 个全绿；新增的 `h19` = 1056、`h20` = 5047、`h21` = 133，均为双端一致、ASan/UBSan/LSan 零活块，返回值都经 Python 模拟核对。**`m08` 失败**，见下文 F4。

五维覆盖与首轮一致（本地、成员导入、模块限定、别名、同名异源、`.jni` 配对）。`m08` 同时属于维度 2（`import lib.{Ring}`）与维度 3（`lib.twice_each`）。

## 5. 新发现的问题

### F4（必改）C99 多 TU：跨模块嵌套展开时，外提循环体函数被写进了错误的 TU

- **现象**：`m08` 的最小复现：模块 `lib` 有私有单 yield `iter fn base`；`Ring.iterate(self)` 里先用内建 `for x in self.data`，再嵌套 `for y in base(x) { yield y * 2 }`；`pub iter fn twice_each(r: Ring)` 里写隐式协议 `for x in r { yield x + 1 }`。主模块调用 `for x in lib.twice_each(r)`。jrt 正确算出 16，C99 编译失败（`C_COMPILE_FAILED`）。报错是 `lib.c` 里 “unknown type name `__jn_yenv_jn_fn_run_…_11_t`” 和 “call to undeclared function `__jn_ybody_jn_fn_run_…_4`”。同样的代码放在一个模块里，C99 正常（16）。只做两层跨模块委托也正常（两层就是 `twice_each` 直接调 `Ring.iterate`，或 `Ring.iterate` 直接调 `base`；探针 `m01`～`m03`、`m07` 和 T20_6 都通过）。
- **首轮是否已存在**：用 `673c5b5a` 的导出树复测，C99 报同样的错，jrt 当时被 F1 挡住。所以这是首轮就有的漏路径，不是返工引入的。基线不支持 iter fn，F4 属于本单引入，在交接单 §2.3 #2（跨模块 `pub iter fn` 与 C99 多 TU）范围内。
- **根因**：在临时副本里加诊断输出实测：两次外提时 `ctx.activeUnitKey` 都是 main。`emit_stmt.ts` 约 2245 行按 `activeUnitKey` 把 env typedef 和前向声明写进 main 的 TU；但外提函数体的状态 `yBodyState.modKey` 取自 `callerModKey = callerFn.modKey`（约 1841 / 2331 行）。嵌套展开跨模块 iter fn 时，`callerFn.modKey` 会被临时切到定义模块（2057 / 2484 / 2533 行，用于解析私有符号）。最后发射函数定义时（约 3031 行，`getUnitBuf(fnState.modKey)`），这个函数体就落进了 `lib.c`，与它的类型声明不在同一个 TU。说白了，“物理所在的 TU”和“名字解析用的模块”被混成了同一个字段。
- **性质**：失败关闭（编译期报错，不会产生错误的二进制），**不是健全性缺陷**。但交接单 §2.3 #2 点名的跨模块能力在三层委托下用不了，而标准库容器很容易写出这种形态。
- **修法建议**：外提函数体的 env typedef、前向声明、函数定义，统一写进调用方函数实际所在的 TU（`activeUnitKey`）；名字解析用的 `modKey` 与输出 TU 分成两个字段。把 `m08` 这种“跨模块 + 三层委托 + 产生外提”的形态加进 T20（双端对拍，并检查公开头没有泄漏私有符号）。修完建议顺手排查 `emit_stmt.ts` 里其他按 `fnState.modKey` 选输出缓冲区、而当时 `callerFn.modKey` 可能被临时切换的地方。

## 6. 台账与提案

- `docs/ledger/compiler.md` 的 D476：返工轮没有改动，仍是“已修，待独立验收”。本轮结论是退回返工，不追加“已验收”。
- 提案状态：本轮不追加。

## 7. 退回返工清单

1. **F4**：按 §5 修复 C99 外提函数体的 TU 归属（typedef、前向声明、定义同在调用方所在 TU，与名字解析用的 `modKey` 分开）。补一个 T20 双端用例锁住（`m08` 的形态：跨模块、三层委托、内层有内建 `for` 加私有单 yield iter fn），并配一刀撤回变异自证。
2. 修完后重跑本报告的 56 个留出探针（`node docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/run_probes.ts <树根> <探针目录>`），期望 56/56；并跑 `node tools/c99_diff.ts --full`，期望 0 失败。

## 需留意事项（告知）

1. **F4 是首轮遗留的漏路径**：首轮留出探针只测到两层跨模块委托，复核轮补了三层才发现，返工本身没有引入回归。F4 与首轮 F1 都出在“嵌套展开时上下文怎么切换”这类记账上，但后端不同、机制也不同：F1 是 jrt 的展开栈栈顶，F4 是 C99 的输出 TU 与解析模块混成一个字段。判定为不同根因，不触发铁律 5。不过展开代码里有多套各自临时切换的上下文变量，后续可以考虑收拢成一个“展开帧”结构。
2. 首轮报告“需留意事项”第 2～6 条（SharedValue 字段 `yield own` 符合规范、`MAX_ITER_INLINE_DEPTH` 计数口径、P-39 总表状态栏被整体改写、`c99_diff --full` 不在常规回归里、32 位只核对代码生成）仍然有效，这里不再重复展开。
3. D476 仍待复核通过时由验收线追加“已验收（根本）”。

## 流程摩擦

无（首轮已报“`c99_diff` 默认往被测树写缓存”，这一轮不重复上报；本轮所有对照都在 `/tmp` 临时副本上做，没有往基线副本写任何文件）。
