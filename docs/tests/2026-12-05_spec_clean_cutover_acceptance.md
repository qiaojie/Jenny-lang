# 验收报告：T-20261205-spec-clean-cutover（`Spec-Clean-Cutover`）

- **验收人：** `claude-acceptance`（独立验收线）
- **日期：** 2026-12-05
- **交接单：** [`T-20261205-spec-clean-cutover.md`](../handoff/T-20261205-spec-clean-cutover.md) · **任务日志：** [`T-20261205-spec-clean-cutover.md`](../log/tasks/T-20261205-spec-clean-cutover.md)
- **验收对象：** `b5ad197a`（实施提交 `5e8561c8` + 日志 `8f6d73fa` + 合入基准 `develop@1182a735` 的合并提交）；验收 worktree 起点 `8b0fc2f1`（只多一笔 fuzz 种子登记）
- **基线副本：** merge-base `1182a735` 的只读导出 `/tmp/jenny_orch_export_dCYnDz`
- **结论：** **已验收**（`PASS_WITH_NOTES`：本单交付全部合格，另有 6 条覆盖面 / 后续排期提醒，见 §8）

---

## 1. 合并解冲突清单

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/plan/archive/slice_c_inference_engine_design.md` | 卷首引用块两行同时被改：基准 `1182a735`（切片 C 拆单）在“任务交接、日志与决策”行补了 `Q3` 决策单链接；本单在“规范与政策依据”行把 `core/01`、`next/01`、`next/00` 的链接改指 `reference/02`、`reference/03`、`reference/01` | 两侧改的是不同的行，语义不冲突：“任务交接、日志与决策”行取基准版（保留 `Q3` 链接），“规范与政策依据”行取本单版（旧目录已拆除，不改会成死链）。正文里基准侧补入的 `D349` 封闭清单与 `C-2` 白名单是自动合并的，未手动改动 |

合并后核对：基准新带入的 11 个文件里，没有任何 Markdown 链接指向已拆除的 `specs/{core,surface,next}/`；四项 `*-check` 全部退出码 0。合并只改了文档，`compiler/`、`tools/`、`library/` 都没有变化。

---

## 2. 主控实测事实（直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **46/46 通过**（42 项复用 PREFLIGHT `6ee5336a` 的结果，复用判据是 `gates.isRegressNeutralPath`；`E16x` 本次实跑 3115 条 × 6 遍差异 0）；`E38` 在主控实测中通过 |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `78 / 28 / 9 / 264 / 128 / 45 / 11`；验收线复算基线副本得到相同的值，**增减全部为 0** |
| `impact_scan` | 可比文件 8125 个，预测清单（`[]`）之外的变化 **0** 处 |
| 新种子 `fuzz`（`409321000`） | 健全性缺陷：内存 0、类型 1；GC 审计缺陷 0；R5b 不可达语句没有增加。这 1 条类型缺陷经主控基线重放判为**基线既有**，见 §7 |
| `formal_check`（X1–X6） | 退出码 0，全部 ✅ |

---

## 3. 交接单逐项核对

### 3.1 三项已拍板修订（`G-56` / `G-57` / `G-58`）

- **`G-56`**：在 `R06` 第 24、151、165、230、262 行和 `R07` §9 第 1、11 行，“全局 `static` 常量 / 限常量”的旧措辞都已改成“仅 `ThreadLocal<T>` / 并发下 `shared(mode) T` / `FiberLocal<T>`，编译期常量一律用 `const`”。用正则扫描 `reference/` 与 `candidate/` 全部 19 卷中“`static`…常量”且不含 `const` 的写法，**命中 0 条**。探针 `g56a`（`static LIMIT: i64 = 10`）在两侧都报 `E0704`，提示文案本身就写着“编译期常量请改用 `const`”；`g56b`（`const`）两侧都零诊断。规范与编译器一致。
- **`G-57`**：`R02 §6` 第 5 条已写明：`??` 作用于 `heap? T` / `handle(own)? T` 时按普通 `UniqueMove` 消费（须显式 `own`，消费后宿主整体置 `Moved`），空位特例只用于 `is some(own …)` 和 `.take()`。探针结果：`g57a`（`own h ?? own d`）零诊断；`g57b`（之后再 `own h`）报 `E0201_USE_AFTER_OWN`，说明宿主整体已 `Moved`、没有留下空槽；`g57c`（不写 `own` 的 `h ?? own d`）报 `E0211_IMPLICIT_MOVE_FORBIDDEN`。三条探针两侧结果相同，规范新措辞与现行编译器一致。
- **`G-58`**：`R14:34`、`R15:121`、`R15:122`、`C02:205` 这 4 处都已改成 `R03 §2.2`，目标标题是 `R03:393` 的“`### 2.2` `VTable` 头部布局与类型查询三算符”，与 `typeid`/`sizeof`/`alignof` 的定义一致。全仓剩下的 `R03 §3.2`（`R02:257` 单态化与字典传递一致、`R13:61` 按类型生成计数函数）都指向 `§3.2 JnTypeDict`，引用正确，不属于本条。

### 3.2 真值源切流与生成物零语义漂移

| 生成物 | 相对 merge-base 的实际差异 | 判定 |
| :--- | :--- | :--- |
| `diagnostics/registry.gen.ts` | 只有头部注释 1 行（顺带修正了旧注释里的错误路径 `docs/design/next/specs/…`） | ✅ |
| `attributes/registry.gen.ts` | 只有头部注释 1 行 | ✅ |
| `syntax/index.gen.ts`、`GRAMMAR_CHECKLIST.md` | 只有真值源路径与 `specHash`（`f1dd2276a7b0 → 8d1af59eaaad`）这 1 行 | ✅ |
| `jenny_grammar.spec.ts` | 头部 1 行 + `OPERATOR_LEVELS` 中正好 **7** 处 `note` 字符串（去掉补丁标签、旧卷号改成 `Rxx §y`）；产生式、关键字、优先级结构 0 差异 | ✅ |
| `builtins_ast.gen.ts` | **0 字节**差异 | ✅ |
| `builtins.gen.ts` | 680 行删 / 680 行增，**全部是 `"specRef"` 字段**。实施日志写的是“`specRef` 与 `notes`”，实测 `notes` 没有变化，属于多报，不影响结论 | ✅ |
| `R17` 自动回填表 | 由 `builtin-sync` 回填，`builtin-check` 一致 | ✅ |
| `library/builtin/*.jni`（7 份） | 用脚本提取 `jenny_*` 代码围栏，与基线逐份比对，**7/7 份完全相同**（arena 118 行、domains 88、marker 153、scalars 1040、slots 50、string 154、vec 77）；围栏外改动的行都是 `|` 表格、`>` 引用或 `<!--` 注释 | ✅ 零语义 |
| `formal/vectors/*.json`（3 份） | 只有 `specRef` / `specRefs` 字符串。新锚点逐一对照了旧归档卷与新章标题，含义一致：`next/03 §12 → R13 §10`（域结束协议）、`§13.4 → §11.4`、`§6.4 → §6.4`、`next/05 §2.2.1 → R12 §2.2.1`、`next/02 §11.3 → C01 §11.3`、`core/02 §2.3.1 → R08 §2.3.1`、`core/05 §7 → R07 §7` | ✅ |
| 4 处源码文件头注释（`gc_guards` / `gc_roots` / `gc_typeinfo` / `type_id`） | 纯注释；节号按新章重映射（如 `§8.4 → §8.3`、`§11 → §9`），已与 `R13` 标题核对 | ✅ |

`compiler/src` 的全部改动只有 4 个 `*_sync.ts` 的路径常量和注释、上面这些生成物和 4 处文件头注释；`compiler/tools` 只改了 `spec_audit.ts` 和 `spec_corpus.ts:61` 的路径。**词法、解析、语义检查、`jrt` 都没有逻辑改动**，与 `impact_scan` 0 变化、`patch_census` 0 增减相互印证。

### 3.3 `spec_audit.ts` 与 17 章零债

- 真实仓库上无参和 `--json` 两种入口都退出码 0；`D1 0 / D2 0 / D3 6 / D3f 9 / D4 5 / D5 37`，与实施日志一致。按文件归类后，`D3`/`D3f`/`D5` 全部在 `candidate/01`、`candidate/02`；正式章只有 5 条 `D4`（历史关键词，不计入零债维度）。**`R01`–`R17` 的 `D1/D2/D3/D3f/D5` 全部为 0。**
- `ZERO_DEBT_VOLUMES` 与 `docs/design/specs/reference/` 下的 17 个文件逐一比对，完全相同。`candidate/` 未纳入，符合交接单。
- `checkZeroDebt(requireVolumePresent=true)` 在受控卷缺失时报 `[ZERO_DEBT] 缺失受控零债卷`，属于失败关闭。`listSpecs()` 新增的目录不存在就跳过，不会造成漏审。

### 3.4 链接切流与旧目录拆除

- `docs/design/specs/{core,surface,next}` 已不存在；`git diff 1182a735 HEAD -- docs/design/archive` **为空**（铁律 11）。
- 用脚本扫描全仓非归档 `.md`（不含 `.git`、`node_modules`、`docs/design/archive`），把链接解析后落在旧三目录的**只有 3 处**，正好是交接单写明“维持原状”的 3 处起点既有坏链（`T-20261107-r15-s5.md:380`、`T-20261128-jrt-slot-family-tags.md:30`、`plan/archive/s1_spec_gaps_argumentation_plan.md:31`）。**有效链接 0 处。**
- `docs_audit --all` 两侧都退出码 0。核心文档失效链接两侧都是 **0 个（235 个文件）**；全仓失效链接 **179 → 178**，按文件逐一比对，唯一的变化是 `next_full_implementation_plan.md` 2 → 1（交接单要求的 L115 坏链修复），**没有新增**。实施日志记的是“230 个文件”，差的 5 个来自合并基准新增的 5 份交接单，不算数字有误。
- 铁律 11 活入口回链：`AGENTS.md`、`MEMORY.md`、`docs/rules/`、`reference/`、`candidate/`、`proposal/`、`runtime/`、`formal/README.md` 中指向 `archive/v0.2-working-specs` 的引用数，基线与待验**完全相同**（0/3/1/0/0/59/2/0，都是指向已归档提案的既有引用），本单**没有新增回链**；新写的 `specs/README.md` 只有 1 处，作为唯一的归档查证入口。

### 3.5 台账只追加

用脚本对 4 份台账逐行比较。先把 Markdown 链接目标归一化，只保留 `#锚点`：

- `builtin_gaps.md` 4 行、`builtin_inherent_impl.md` 3 行、`compiler.md` 2 行、`spec_gap_ledger.md` 5 行：**只改了链接路径**，显示文字和锚点都没变（`04043902` 的 preflight 第 7 项允许这种改动）；
- `spec_gap_ledger.md` 的 `G-05`/`G-55`/`G-56`/`G-57`/`G-58` 这 5 行：**只在状态列末尾做了纯插入**，没有删除或改写；
- 4 份台账行数都没变，没有删除任何条目。

### 3.6 实施方数字核对

| 实施方自报 | 验收线实测 | 结论 |
| :--- | :--- | :--- |
| `spec_audit` D1 0 / D2 0 / D3 6 / D3f 9 / D4 5 / D5 37 | 相同 | ✅ |
| `docs_audit` 全仓失效链接 178（≤ 179） | 178（基线 179） | ✅ |
| `MEMORY.md` 37.5 KB、§1 4.6 KB、`AGENTS.md` 5.4 KB | 相同 | ✅ |
| `orch_std_1_schema_test` 49/49 | 49/49 | ✅ |
| `orchestrator_std_factory_test` 13/13 | 13/13（需去掉会话注入的 `GIT_CONFIG_*`，见 §9） | ✅ |
| `surface` 单测 32/32 | 32/32 | ✅ |
| `tsc -p tools/tsconfig.json` 0 错误 | 0 错误 | ✅ |
| `regress --full` 首跑时 `E16` 报 ENOENT，修 `spec_corpus.ts:61` 后转绿 | 主控实测 `E16` 3093/3093 | ✅ |

---

## 4. 修法性质独立判定

| 修复项 | 性质 | 规则唯一定义处 / 依据 |
| :--- | :--- | :--- |
| `G-56` 措辞清理 | **根本** | `R06 §6.2`（全局 `static` 允许的类型）；编译器 `E0704` 已经按此执行，这次改动只是让规范与之一致 |
| `G-57` 解包三分流修订 | **根本** | `R02 §6` 第 5 条 + `R08 §4.3` / `§5.1`；编译器行为不变，探针 `g57a`～`c` 已锁定 |
| `G-58` 交叉引用更正 | **根本** | `R03 §2.2` 标题 |
| 四个 `*-sync` 路径切流与生成物重生成 | **根本** | 单一真值源 `R14`–`R17`；生成物都由 sync 脚本产出 |
| `spec_audit.ts` 新旧卷号双检 + 17 章零债 | **根本** | `ZERO_DEBT_VOLUMES` 唯一清单；旧卷号拦截是通用正则，不针对具体语法形状 |
| `spec_corpus.ts:61` 同源路径补齐 | **根本**（同源顺手修复，与交接单 §1.2 是同一个根因：硬编码旧注册表路径） | `R15` |
| 链接分流 778 处 + 拆除旧目录 | **根本** | `SC0-Q6=A` |

没有新增 `// TEMP(...)`，没有平行旁注表，`patch_census` 增减全部为 0。**补丁 0 项、临时措施 0 项。**

---

## 5. 撤回变异表（在 `/tmp` 临时副本上做，做完已还原并删除）

| # | 变异 | 期望 | 实测 |
| :--- | :--- | :--- | :--- |
| M1 | `R09:26` 的 `R08 §2.6` 改成 `R08 §99.9` | `spec_audit` 报 D1，退出码 1 | ✅ 退出码 1，`[ZERO_DEBT] …09_views_and_origin.md:26 [D1] 目标章节不存在：R08 §99.9` |
| M2 | 在 `R11` 末尾注入 `next/04 §1` | D1，退出码 1 | ✅ 退出码 1，`引用已拆除的旧卷 next/04 §1` |
| M2b | 在 `R01` 末尾注入 `core/02（§4.3）` 与 `surface/01 卷 §2` | 两条都报 D1 | ⚠️ 退出码 1，但**只拦住了 `surface/01 卷 §2`**；全角左括号写法 `core/02（§4.3）` 没被正则匹配（见 §8 第 2 条） |
| M2c | 在 `R05` 注入相对链接 `../next/04_arena.md` | D1 失效链接 | ✅ 退出码 1 |
| M2d | 在 `R17` 注入 `R18 §1` | D1 引用不存在的卷 | ✅ 退出码 1 |
| M3 | 从 `ZERO_DEBT_VOLUMES` 删掉 `R09` | 单测变红 | ❌ **`surface` 32/32 仍然全绿**：测试第 7 条注释写了“全部在 `ZERO_DEBT_VOLUMES` 中”，但只断言了零违例，没有断言清单成员。基线测试也是这种写法（见 §8 第 1 条） |
| M4 | 删掉 `d1()` 里的旧卷号拦截循环 | 单测变红 | ✅ `surface` 单测退出码 1 |
| M5 | `--check-file` 模式下不加载全仓查找表（`d1(docs)`） | 单测变红 | ✅ 退出码 1 |
| M6 | `keyOf()` 不再把 `reference/` 映射为 `Rxx` | 单测与审计都变红 | ✅ 单测退出码 1，`spec_audit` 退出码 1 |
| M7 | `spec_corpus.ts:61` 改回 `next/08` | `E16` 报 ENOENT | ✅（实施方首跑时已实测到 ENOENT；`--only` 部分运行会跳过覆盖率读取，所以只作旁证） |
| M8 | 诊断注册表 `REGISTRY_DOC_REL` 改回 `next/08` | `diag-check` 失败 | ✅ Node 抛出异常 |
| M9 | `BUILTIN_DOC_REL` 改回 `next/10` | `builtin-check` 失败 | ✅ `✗ 缺少汇总文档 …next/10_builtins_registry.md` |
| M10 | 诊断 `SPEC_DIRS_REL` 去掉 `candidate` | 诊断单测变红 | ✅ `tests/diagnostics` 退出码 1，断言 `startsWith("docs/design/specs/candidate/")` 失败 |

---

## 6. 留出探针

本单**不改语言语义**（已核实 `compiler/src` 只有路径常量、注释和生成物变化，`impact_scan` 0），所以五维探针（本地 / 成员导入 / 模块限定 / 同名异源 / 配对 `.jni`/`.jn`）中涉及名字解析的维度没有新的触点可测。探针集中验证两件事：拍板修订后的规范是否与编译器一致，fuzz 缺陷是否为基线既有。探针文件在 [`2026-12-05_spec_clean_cutover_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_cutover_probes/)。

| ID | 探针 | 维度 | 待验 | 基线 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H01 | `g56a.jn`：`static LIMIT: i64 = 10` | 本地 | `E0704`（提示改用 `const`） | 相同 | ✅ 与 `G-56` 新措辞一致 |
| H02 | `g56b.jn`：`const LIMIT: i64 = 10` | 本地 | 零诊断 | 相同 | ✅ |
| H03 | `g57a.jn`：`own h ?? own d`（`h: heap? Box1`） | 本地 | 零诊断 | 相同 | ✅ |
| H04 | `g57b.jn`：H03 之后再 `own h` | 本地 | `E0201_USE_AFTER_OWN`（宿主整体 `Moved`） | 相同 | ✅ 与 `G-57` 一致，没有空位特例 |
| H05 | `g57c.jn`：不写 `own` 的 `h ?? own d` | 本地 | `E0211_IMPLICIT_MOVE_FORBIDDEN` | 相同 | ✅ 须显式 `own` |
| H06 | `rep.jn`：`import std.mem.{replace}` 后调用 `replace(mut a)` | 成员导入 | `E0346_ARG_COUNT_MISMATCH` | 相同 | ✅ 真实 CLI 会拒绝，说明 fuzz 那条是框架假阳性（`D364`） |
| H07 | `mem.replace(mut a)`（只在 `/tmp` 跑过，未入库） | 模块限定 | `E0346` | 相同 | ✅ |

---

## 7. fuzz 缺陷处置

种子 `409321000` 的 `type_defect_1`（种子单元 `E0339/E0339-P54`，变异“删除实参”，`replace(mut a)` 被放行后 `jrt` 报 `undefined 不能定型为 i64`）。主控基线重放判为**基线既有**。它就是台账中**已登记**的 [`D364`](../ledger/compiler.md#d364)（`fuzz.ts` `withMain` 剥离包路径后，`import std.mem.{swap, replace}` 被当作未装载外部导入放行；连种子和变异都一样），当前状态“待排期”。H06/H07 证明真实 CLI 在两侧都会正确报 `E0346`，因此与本单无关、不重复登记，**不计入 `soundness_defects`**。

---

## 8. 需留意事项（告知）

1. **`ZERO_DEBT_VOLUMES` 清单成员没有测试锁**（M3 变异存活）：`spec_audit_tests.ts` 第 7 条注释写了“全部在 `ZERO_DEBT_VOLUMES` 中”，但断言只检查 17 章零违例；以后有人从清单删掉一章，单测和 `E15` 都不会变红。基线的四卷版测试也是同一写法，不是本单引入；当前清单经验收线逐项核对，17 章齐全。已在 `todo.md` 新增后续待办：在测试中 `import { ZERO_DEBT_VOLUMES }` 并逐章断言 `has(vol)`，同时修正注释。
2. **`d1()` 卷号正则不认全角左括号写法**（M2b）：`R08（§2.6）`、`core/02（§4.3）` 这类“卷号（§节号）”的写法，新旧两条正则都匹配不到（只允许卷号与 `§` 之间出现右括号、“章”或“卷”）。现行 19 卷中这种写法**命中 0 处**，暂时没有实际漏审；正则形状沿用基线。已与第 1 条合并为同一条后续待办。
3. **旧卷号文字标签仍留在编译器诊断文案、代码注释和规则文档里**：交接单的范围是 Markdown **链接**切流，以下不在范围内，但旧目录拆除后已经失去对应文件——
   - 用户可见的诊断文案，例如 `frontend/blueprint_signature.ts:822/842/860` 的 `（surface/02 §1）`，以及 `jenny.ts` 的 `builtin-check` 成功提示和 `diag-sync`/`attr-sync`/`builtin-sync` 帮助文本里的 `next/08`/`next/09`/`next/10`（实施方已报 `builtin-check` 这一处）；
   - 大量源码注释，例如 `ownership_checker.ts` 158 处、`decl_check/check.ts` 57 处、`backend/js/gen.ts` 54 处；
   - 活规则文档：`docs/rules/design_principles.md:10`（“拿不准时先查 `surface/01`”）、`compiler_architecture_guide.md:61/62/216`、`spec_change_sop.md:102`。

   改诊断文案会影响快照和语料，按交接单 §2 第 2 条不能在本单改。已在 `todo.md` 新增后续待办“旧卷号文字标签换成新短代号”。
4. **合并基准带入的切片 C 与 JrtProfiler 交接单使用旧卷号文字标签**：共 43 处 `core/01`、`next/01` 等纯文字标签（没有坏链），开跑前建议顺手换成 `Rxx`，并入第 3 条的待办。
5. **fuzz 种子 `409321000` 的 1 条类型缺陷就是已登记的 `D364`**（fuzz 框架假阳性，基线既有，状态“待排期”），本单不重复登记，也不计入健全性缺陷。
6. **`E38` 检查耗时守卫对机器负载敏感**：合并后验收线在负载约 5（2 核）时跑快速回归，`E38` 超阈值（`meth400` 5.5 秒，阈值 5 秒）；主控全量实测时 `E38` 通过。本单没有改检查器逻辑，属于环境抖动。

---

## 9. 流程摩擦

1. **验收会话注入的 `GIT_CONFIG_*` 环境变量会导致 `orchestrator_std_factory_test` 第 2.1 条误报**：编排器给验收会话注入了 `GIT_CONFIG_COUNT=1` / `GIT_CONFIG_KEY_0=core.hooksPath` / `GIT_CONFIG_VALUE_0=<验收 worktree>/tools/githooks`。这组变量优先于测试在夹具仓库里写入的 `core.hooksPath`，结果夹具 pre-commit 钩子没有执行，“DESIGNING 阶段暂存 `.jn` 必须被拒绝”断言失败（12/13）。用 `env -u GIT_CONFIG_COUNT -u GIT_CONFIG_KEY_0 -u GIT_CONFIG_VALUE_0` 重跑后 13/13 通过。建议测试在起子进程时清掉 `GIT_CONFIG_*`，或者编排器改用其他方式注入钩子路径。
2. **验收 SOP §3 的五维留出探针，对“零语义改动的规范 / 工具切流单”没有适用说明**：本单不改名字解析和检查逻辑，五维中的多数维度没有新触点。验收线的处理是：在报告里说明不适用的理由，探针集中用于验证规范修订与编译器是否一致。

---

## 10. 结论

**已验收（`PASS_WITH_NOTES`）。** 交接单 §1.1–§1.6 六块全部完成；§4 的核查要点全部核实（生成物零语义漂移、三项修订与编译器一致、17 章零债与 D1 拦截变异变红、旧目录零有效外链、`archive/` 零改动、台账只追加）。修法全部为根本修复，补丁与临时措施都是 0，`patch_census` 增减 0，`impact_scan` 预测外变化 0。没有本单引入的健全性缺陷。

验收线收尾：

- 在 `spec_gap_ledger.md` 的 `G-05`、`G-55`、`G-56`、`G-57`、`G-58` 状态列末尾追加“已验收（根本）”；
- 在 `todo.md` 勾选 Step B 与第 4 单两行待办，并新增 2 条后续待办（§8 第 1+2 条、第 3+4 条）；
- 在交接单末尾追加 `## 验收结论`。

本单没有落地提案，不涉及提案状态收尾。
