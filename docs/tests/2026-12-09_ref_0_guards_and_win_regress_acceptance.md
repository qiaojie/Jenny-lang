# 验收报告：T-20261209-ref-0-guards-and-win-regress（`Ref-0`：`patch_census` 补盲、`SemaDiagnostic` 归位、Windows 回归 5 脚本兼容与架构图纸抽检）

- **验收 Agent：** `claude-acceptance`（独立验收线）
- **验收日期：** 2026-12-10（报告名按编排提示词沿用 `2026-12-09_…`）
- **批次：** `B-20261209-ref-wave0`
- **待验提交：** `eae794bc`（相对 merge-base `5ab386b3`，改动 31 个文件）；验收 worktree 起点 `22778a96`（仅多主控登记 fuzz 种子的一笔）
- **交接单：** [`T-20261209-ref-0-guards-and-win-regress.md`](../handoff/T-20261209-ref-0-guards-and-win-regress.md)；任务日志：[`docs/log/tasks/T-20261209-ref-0-guards-and-win-regress.md`](../log/tasks/T-20261209-ref-0-guards-and-win-regress.md)
- **结论：** ✅ **已验收**（附告知项，回执 `PASS_WITH_NOTES`）

---

## 1. 结论摘要

本单 4 项交付都做到了，修法是根本修复，没有改变任何语言语义：

1. `patch_census.py` 改为按目录动态扫描，补上 `backend/c99`、`backend/lower`、`verify/gc`、`verify/arena`。默认普查从 35 个文件扩到 60 个，没有重复行；
2. `SemaDiagnostic` 改由 `compiler/src/diagnostics/sema_diag.ts` 定义，这个文件不依赖 `verify/`。`ownership_checker.ts` 没有留转发壳，`compiler/src/` 下已没有从 `ownership_checker` 导入 `SemaDiagnostic` 的代码；
3. Windows 下 5 处回归脚本断口（`E12` / `E31` / `E37` / `E38` / `E49`）已按交接单逐项修平。Linux 实测行为与基线完全一致（`E37` 扫描结果和基线逐字节相同）；
4. 架构图纸抽检更正了 7 处，验收线逐条对照源码和登记表复核，全部属实。

`impact_scan` 预测外变化为 0，`regress --full` 50/50，两轮新种子 fuzz 都没有缺陷。没有发现本单引入的问题，也没有需要登记的范围外缺陷。

---

## 2. 确定性事实（主控实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full` | **50 / 50**：47 项复用 `PREFLIGHT` 在 `4fa14a88` 上的结果，因为之后只改了回归不读的路径；`E16x --full` 本次实跑，3216 条 × 5 遍加 CLI 壳 16 条，差异 0，耗时 50.1 秒 |
| `regress --catalog` | 一致 |
| `patch_census`（双目录） | 合计 `S=97 F=38 T=6 R=215 W=163 K=53 G=13` |
| `impact_scan` | 可比文件 8849 个，预测外变化 **0**（预测清单全空） |
| 新种子 fuzz `847416000` | 退出码 0；健全性缺陷 0（内存）/ 0（类型）；GC 审计缺陷 0；R5b 0 |
| 新种子 fuzz `847416001`（`--gc-fault`） | 退出码 0；健全性缺陷 0 / 0；GC 审计缺陷 0；R5b 0 |
| `formal_check` | 未跑（本单没有改到 `formal/` 的触发路径） |
| 关键分项 | `E19` tsc 0 错误；`E37` 16 项，登记一致；`E38` 3 个探针都在阈值内；`E43` 43 个文件，0 违规；`E49` 14/14；`E12` 32/32；`E31` 21 passed |

---

## 3. 验收线复测（导出副本 `/tmp/jenny_acc_ref0_*`，`git archive HEAD`，测完已删除）

| 项目 | 命令 | 实测 |
| :--- | :--- | :--- |
| 编译器类型检查 | `tsc -p compiler/tsconfig.json --noEmit` | 0 错误 |
| 工具类型检查 | `tsc -p tools/tsconfig.json --noEmit` | 0 错误 |
| 回归自测锁 | `node tools/tests/ref0_guards_test.ts` | **27 passed, 0 failed** |
| `E43` 导入守卫 | `cd compiler && node tools/lower_import_guard.ts` | 43 个文件，0 违规（白名单 2 项，命中 2 处）；规则自检 37/37 |
| 状态守卫 | `cd compiler && node tools/state_guard.ts` | src 16 项与登记一致，runtime 0 项；自检 27 项通过 |
| 文档链接 | `cd compiler && node tools/docs_audit.ts`（验收 worktree 内，只读） | 失效链接 0 个（264 个文件） |
| `patch_census` 单目录 | `python3 docs/tests/patch_census.py <待验>/compiler` | 退出码 0；**60 行文件、0 重复**；4 个新目录共 29 行（c99 12、lower 8、gc 5、arena 4），即旧 `FILES` 已有 lower 的 4 个之外新增 25 个；合计 `97/38/6/215/163/53/13` |
| `patch_census` 双目录 | `python3 docs/tests/patch_census.py <待验>/compiler <基线>/compiler` | 7 列差分都是 0（两侧用同一版脚本） |
| 基线脚本对照 | `python3 <基线>/docs/tests/patch_census.py <基线>/compiler` | 合计 `79/29/5/211/122/47/12`，与任务日志写的原基线一致 |
| `E37` 行为等价 | 两侧各自调用 `scanState()` 后序列化 | 两侧都是 **16 项**；序列化后 2469 字节，哈希相同（`-1756459067`），逐字节一致 |
| `E37` Windows 模拟 | `relPosixPath` / `canonScanPath` 传 `isWin=true` | `C:\Repo\compiler\src` 对 `c:/repo/…/verify/x.ts` 得到 `verify/x.ts`；末尾带反斜杠的基目录也能正确裁剪；Linux（`isWin=false`）下前缀只差大小写时仍按原 `relative` 回退，行为和基线相同 |
| 静态核验 | `git grep -n "from.*ownership_checker" compiler/src/` | 只剩 3 行（`sema/check.ts`、`verify/effect_inferencer.ts`、`verify/flow_summary.ts`），都不导入 `SemaDiagnostic` |

---

## 4. 撤回变异（在 `/tmp` 临时副本逐刀独立进行，测完已删除）

| # | 变异 | 判别手段 | 结果 |
| :-- | :--- | :--- | :--- |
| M1 | `patch_census.py` 的 `DYNAMIC_DIRS` 去掉 `backend/c99` | `ref0_guards_test` | **转红**（25/2）：缺 `backend/c99/*` 代表文件；双目录 `W +1` 检不出 |
| M2 | 去掉 `*.gen.ts` 排除 | `ref0_guards_test` | **转红**（25/2）：夹具里的 `ignored.gen.ts` 被计入 |
| M3 | 撤回 `dict.fromkeys` 去重，并在 `FILES` 里重复硬编码 `backend/lower/index.ts` | `ref0_guards_test` | 不转红，属**等价变异**：`census()` 的输出本来就是以 `rel` 为键的 dict，重复键会自动合并，表格不会出现重复行；`dict.fromkeys` 只是冗余保险，不是漏锁 |
| M4 | `ownership_checker.ts` 加回 `export type { SemaDiagnostic }` 转发壳 | `ref0_guards_test` | **转红**（26/1） |
| M5 | 撤回 `corpus.ts` 的 `\\` → `/` 归一 | `ref0_guards_test` | **转红**（26/1） |
| M6 | 撤回 `check_perf_guard.ts` 的 `pathToFileURL(...).href` | `ref0_guards_test` | **转红**（26/1） |
| M7 | 撤回 `spec_audit_tests.ts` 的 `"junction"` | `ref0_guards_test` | **转红**（26/1） |
| M8 | 撤回 `canonScanPath` 在 Windows 下的大小写归一 | `ref0_guards_test` | **转红**（26/1）：`F:/…` 和 `f:/…` 不再相等 |
| M9 | 撤回 `relPosixPath` 在 Windows 下按大小写不敏感比较前缀 | `ref0_guards_test` | **转红**（26/1）：结果变成 `../f:/…` |
| M10 | 撤回 `domains_modules_tests.ts` 的 `llvm-nm` 回退 | `ref0_guards_test` | **转红**（26/1） |
| M11 | 在 `backend/c99/emit_expr.ts` 注入 `switch (x.kind) {}`（交接单完成标准 5①） | 双目录 `patch_census.py` | **精准检出**：`backend/c99/emit_expr.ts` 的 `W 3（+1）`，合计 `W 164（+1）` |

---

## 5. 逐项审阅与修法性质

| 交付项 | 审阅要点 | 修法性质 |
| :--- | :--- | :--- |
| `patch_census.py` 动态扫描 | 原来只扫 `decl_check` 的函数被推广成目录表 `DYNAMIC_DIRS`；`FILES` 里硬编码的 4 个 `backend/lower` 路径已移除，交给动态扫描覆盖；CLI 用法、7 列口径和 `show()` 的并集逻辑都没变；`verify/decl_check` 现在也排除 `*.gen.ts`（当前该目录没有生成物，结果不变） | 根本 |
| `SemaDiagnostic` 归位 | 新文件只依赖 `frontend/span.ts`；全部 10 处导入（9 个 `src` 文件加 `decl_split.ts`）都改为直接导入新文件；`lower_import_guard` 自测夹具把示例里的 `SemaDiagnostic` 换成 `FlowImpl`，仍然是“从 `verify/` 导入”的反例，自测语义没变 | 根本 |
| `E12` | 只在 `win32` 下传 `"junction"`；Linux 传 `undefined`，与原来的默认行为相同 | 根本 |
| `E31` | 在 `specCorpus()` 这个唯一生产点归一 `u.id`；`typed_core_tests.ts` 查找时再归一一次，是冗余但无害的双保险；Linux 上 `relative()` 结果不含 `\`，所以零变化 | 根本 |
| `E37` | `scanState` 改用绝对路径，加上 `Set` 归一比较；Linux 结果与基线逐字节相同（见 §3） | 根本 |
| `E38` | `--import` 改传 file URL（Windows 下传 `C:\…` 会被当成 URL scheme 而报错，这是根因）；输出按 `\r?\n` 拆行 | 根本 |
| `E49` | 5 份测试在 `win32` 下给输出路径加 `.exe`；`listBinarySymbols` 先试 `nm`、再试 `llvm-nm`，每个工具都是先无参数、后 `-gU`，与原来“优先返回完整符号表”的语义相同；`maxBuffer` 提到 16 MB，只放宽不收紧 | 根本 |
| 架构图纸抽检 | 7 处更正全部复核属实：`W0204`、`W0301` 在 `registry.gen.ts` 里是“退役”；`W0302`、`W0303` 是现行码；不存在 `W0709`；`driver.ts` 共 503 行，`ensureRuntimeStaticLib`、`buildC99Binary`、`runC99Binary` 分别在 `:189`、`:275`、`:402`；`NEUTRAL_SEMA_GUARDED_FILES` 确有其表；`decl_check` 下 20 个模块 | 一次性更正 |
| `ref0_guards_test.ts` | 放在 `tools/tests/*_test.ts`，`cd tools && npm test` 会自动收进去；27 条断言，撤回变异 10/10 都能判出（M3 是等价变异） | 根本 |

**五维留出探针：** 本单没有改语言语义、检查器、类型推导或代码生成，五维探针不适用。语义等价性由 `impact_scan` 预测外变化 0、`E16x` 交叉校验差异 0、两轮新种子 fuzz 零缺陷这三项共同证明。

**范围核对：** 31 个改动文件都在交接单范围内，另有主控同步的 `docs/orchestrator/` 编排记录。没有改 `runtime/c99/`、诊断码、文法、属性、内建表或生成物。交接单没有点名台账条目或提案，本单不需要做台账或提案收尾。`docs/plan/todo.md` 第 27 行的“批 A”是整批 5 个单的汇总待办，不对应本单一单，所以不勾选，留到波次出口一并收口。

---

## 需留意事项（告知）

1. **Windows 本机 50/50 仍是目标值（待实测）**：Linux 宿主上只能验证行为等价和路径函数模拟。合入后需要用户在 Windows 本机跑一次 `node compiler/tools/regress.ts`，确认 `E12` / `E31` / `E37` / `E38` / `E49` 真的通过。
2. **门禁覆盖面提醒**：`ref0_guards_test` 对 `E12`、`E31`、`E38`、`E49` 的锁是检查源码文本里是否含相应写法，不是在 Windows 上实际执行；真正有行为级单测的只有 `E37` 的路径归一函数。所以这几处在 Windows 上的实际效果，只能靠第 1 条的本机补测来确认。
3. **`patch_census` 绝对基线上调**：默认普查从 35 个文件扩到 60 个，单目录合计从 `79/29/5/211/122/47/12` 升到 `97/38/6/215/163/53/13`。以后的单做双目录对照时两侧都用新脚本，可比；但如果直接拿历史报告里的单目录绝对数比较，要先换成同一口径。
4. **小瑕疵，不阻塞**：架构图纸 §3 的速查表把 `W0302`–`W0308` 概括为“可空括号/常量栈分配/未使用值警告…”，漏写了 `W0302_NONCANONICAL_SHARED` 的含义。这只是描述不够完整，码段范围本身是对的，留给后续图纸维护顺手补。

## 流程摩擦

无。
