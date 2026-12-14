# `T-20261202-std-prep-frontend` 独立验收报告（`std` Phase 1.1 前端清障：`D339`、`D340`，连带 `D346`）

- **验收线**：`claude-acceptance`（编排批次 `B-20261202-std-prep-frontend`，验收 worktree `orch/T-20261202-std-prep-frontend-acc`）
- **验收对象**：合并后提交 `69f9c491`（实施提交 `415bdcc2` 加 develop `41148229` 合流），相对 merge-base `41148229` 改动 90 个文件；待验分支头 `728b85bf` 只多一笔 fuzz 种子登记
- **对照基线**：只读副本 `/tmp/jenny_orch_export_TrBYwR`（merge-base `41148229`）
- **结论**：**退回返工**。D339（白盒收紧、效果边）、D346、D340 #1（配对双固有 impl）、D340 #3（`std.mem` 测试段）都核对合格；D340 #2（跨包 Trait impl 隔离）的规则 ③ 少了一个规范写明的条件，会放过私有模块里的 impl；规则 ③、④ 也都没有测试锁住。两处都是本单范围内、根因清楚的局部修复。

## 1. 门禁实测（主控事实块，验收线未重跑）

| 项目 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 44 / 44（`E16` 2889 条：run 2867/2867、gap 18、known 4；`E16x` 2889 条 × 6 遍差异 0；`E19` tsc 0 错误；`E20` 157 passed；`E23` 健全性缺陷 0 / 0；`E24` 健全性缺陷 0 / 0；`E25` 23 个测试通过；`E42` predicate 120/120、matrix 198/198、formal_lags=0；`E44` 29 通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `67 / 27 / 9 / 277 / 125 / 41 / 10`，与实施日志 §3 报的基准合计相同，净变化 0 |
| `impact_scan` | 可比文件 7228 个，预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `956296001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径） |
| 越界核查 | `git diff --name-only 41148229 69f9c491` 中 `compiler/runtime/` 与 `library/builtin/` 改动数为 0 ✅ |

**实施方数字核对（铁律 7）**：实施日志报的 `regress` 44/44、`--catalog` 309/309、`impact_scan` 预测外 0、`patch_census` 净 0、fuzz `956296000` 缺陷 0/0，与主控在合并后提交上的实测一致或同口径；fuzz 种子已登记进批次 `fuzz_seeds.json`。`impact-predict` 是实施期回填的 6 条路径，实施日志“需留意事项”第 5 条已如实说明。

## 2. 规范与决策核对

- **Q1 = A 落地**：`surface/02 §4.3` 新增“跨包 `Trait impl` 可见性隔离”条文，写明只作用于跨包、同包维持传递可见、四条放行规则与统一消费面，和决策单选项 A 一致。代码 `buildVisibleImplFilter` 的同包放行（`package.ts:1613`）有语料 `E0339-P53` 锁住（变异 V1 变红）。
- **其他规范同步**：`next/02 §5.1` 第 8 行、`next/03` 规则 5 与 $E_{\text{gc}}$ 列表、`core/05` 卡片第 1 行、`core/04 §5.2` 能力映射表都按 `P36-Q9 = A`、`Q7 = a` 改写，措辞和交接单一致。
- **`library/` 改动**：`library/std/Tapestry.toml` 收紧为规范 6 标签；`library/std/mem/mod.jni:21` 去掉字面量前多余的 `own`（原来报 `W0203`），不改测试语义。

## 3. 撤回变异（临时副本 `/tmp/jenny_acc_spf_*`，测完已删）

| 刀 | 改动（每次只动一处） | 跑什么 | 结果 |
| :-- | :-- | :-- | :-- |
| V1 | 删掉 `buildVisibleImplFilter` 的同包放行（`package.ts:1613`） | `spec_corpus --only=E0339-P52,E0339-P53,E0339-P54` | ❌ 变红：`E0339-P53` 多报 `E0339`，run 2/3 ✅ 锁住 |
| V2 | 规则 ② 改为恒假（`package.ts:1619`） | 全量 `spec_corpus` | ❌ 变红：`E0339-P52` 多报 `E0339`，run 2866/2867 ✅ 锁住 |
| V3 | 规则 ③ 改为恒假（`package.ts:1621`） | 全量 `spec_corpus` + `exec_tests` | **仍全绿**（2867/2867、157 passed）→ 规则 ③ 没有任何测试锁住 |
| V4 | 规则 ④ 改为恒假（`package.ts:1626-1632`） | 全量 `spec_corpus` + `exec_tests` | **仍全绿**（2867/2867、157 passed）→ 规则 ④ 没有任何测试锁住 |
| V5 | `gen.ts:1824` `implInfoOf` 去掉约束后缀 | `spec_corpus --only=E0114` + 探针 H06 run | 仍全绿（73/73，H06 pass）。核对：同目标多固有 impl 的方法名不能重叠（否则报 `E0317`），后端按名分派时有没有这个后缀结果一样，属于一致性改动，记为提醒，不退回 |
| V6 | `call_sig.ts` `swap` 分支不写 `noteCall` | `run library/std/mem/mod.jni` + `exec_tests` | 仍全绿（1/1 pass、157 passed）。核对：`gen.ts` 已按 `std::std.mem:swap` 身份直接发射 `rt.memSwap`，两处修法互为冗余，记为提醒，不退回 |

实施方报的 `M1`～`M4`（含 `M1b`）覆盖 D339 前半、效果边、双固有 impl 合并、整条过滤器，本轮不重复。

补充变异（证明返工所需探针可行）：V3 状态下 `H01p` 变红（报 `E0339`）、`H01` 转为报 `E0339`；V3 + V4 同时生效时 `H10` 才变红。说明把规则 ③ 的位置条件补上后，`H01`、`H01p`、`H10` 三个探针可以分别锁住规则 ③ 的正反两面和规则 ④。

## 4. 五维留出探针

探针文件与逐条实测见 [`2026-12-02_std_prep_frontend_acceptance_probes/README.md`](../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/README.md)。按问题归类：

### 4.1 不合格：规则 ③ 少了“impl 所在模块”的条件（本单范围，退回）

- **规范**：`surface/02 §4.3` 新增条文规则 ③：“`Target` 为非内建用户类型、其声明身份键经……花括号 `pub import sub.{Target}` 重导出链对外可见，**且该 `impl` 声明在 `Target` 的定义或重导出模块中**”。实施方设计卡 §0.3-4 也写了“且 `f` 为该类型的声明/重导出模块”。
- **代码**：`package.ts:1621` 只判断 `visibleTypeKeys.has(impl.forType.declKey)`，没有核对 impl 所在模块；`recordExportedMember` 也只记了类型键，没记定义模块和重导出模块。
- **实测**：`H01`：`pkga` 门面 `pub import pkga.types.{Foo}`，`mod.jn` 私有 `import pkga.hidden`，`hidden` 里有 `trait Secret` 与 `impl Secret for Foo`。外部包 `import pkga.{Foo}` 后调 `f.secret()`，待验提交 **0 诊断放行**，规范要求报 `E0339`。对照 `H01b`：把同一 impl 写给内建 `str`，待验提交正确报 `E0339`。说明只要宿主是被重导出的用户类型，私有模块里的任意 Trait impl 都会泄漏，正是 D340 #2 要堵的情形。
- **性质**：可见性规则漏判，属于本单范围内的局部漏路径，不涉及内存或类型健全性（运行期仍能正常执行），不计入 `soundness_defects`。

### 4.2 不合格：规则 ③、④ 没有测试锁（漏测，随 4.1 一起补）

V3、V4 删掉规则后全量语料与 `exec_tests` 仍全绿（§3）。规则 ④ 目前还会被规则 ③ 的漏判兜住（`H10` 在 V4 下仍通过），补好 4.1 后它才真正起作用，必须同批加正例锁住。

### 4.3 合格项

| 修复 | 探针 | 结论 |
| :-- | :-- | :-- |
| D339 前半（白盒收紧） | H07a/b/c/e/f、H08 | 嵌套 `Vec<HashMap<…>>` 中藏 `handle(own)` 能拒绝；`VecDeque` 与改名 `MyDeque` 成对探针结论一致（基线两者不一致）；遮蔽内建 `Vec` 时字段归纳生效；`HashMap<i64, gc Node>` 嵌在 `Vec` 里在 stress 档运行通过，基线同一程序在 jrt 内部断言崩溃 |
| D339 后半 + 连带 A + D346 | H09（5 格） | 模块函数作值、成员导入裸调、成员导入类型关联函数作值、模块限定类型关联函数作值都推出 `["IO"]`；纯 `Duration.from_secs` 作值推出 `[]` |
| D340 #1（双固有 impl） | H06、H06m、H06n | 三组约束（含 `.jni` 别名 `EH` 与 `.jn` 展开写法）check 与 run 通过；打乱 `.jn` 块顺序不影响配对；故意写错约束准确报 `E0114`，不叠报 |
| D340 #2 其余规则 | H03a～H03d | 成员导入、模块整体导入、泛型约束 `T: pkga.PubTrait` 三种写法下，公开 Trait 可用、私有 Trait 报 `E0339`（基线全部放行） |
| D340 #3（`std.mem`） | 主控 `regress`（`exec_tests` #157）+ V6 | `std/mem/mod.jni` 直跑与下游 run 都通过 |

维度 2 说明：验收 SOP §3 维度 2 要求测 `use pkg.{Item as Alias}`，但现行文法不支持导入重命名（`import pkga.{PubTrait as PT}` 新旧编译器都报 `E0105`），改用不带重命名的成员导入（H03a、H03b）。

### 4.4 发现的基线既有问题（已登记台账，不计入本单）

- **D350（新登记）**：两个包对同一类型各自实现不同 Trait 的同名方法时，`check` 放行，运行期按“宿主类型 + 方法名”分派，调到另一个包的实现，`.jni` 契约也会套错（H02、H02b；单包同形写法报 `E0317`，见 H02c）。基线 `41148229` 实测结果完全相同，根因在后端方法表与跨包重叠判定，与本单的可见性过滤无关。
- **D351（新登记）**：`impl Trait for str` 后对字面量初值的 `str` 调方法，运行期报 `illtyped：未定义的方法`（H12）。这是实施日志告知项第 4 条的观察，验收复现后登记；基线相同，修法在 `compiler/runtime/jrt.ts`，本单禁止改，留 `Builtin-Prep-3` 与 `D341` 同批。

## 5. 修法性质独立判定

| 修复 | 判定 | 规则唯一定义处与依据 |
| :-- | :-- | :-- |
| D339 前半 | **根本** | `predicates.ts` `WHITE_BOX` 收紧为 `Vec`、`SlotBuf` 两项，`gc_typeinfo.ts` 的描述符类型同步收紧，未知容器名走失败关闭断言。提醒：“未被用户同名类型遮蔽”这一判断在 `predicates.ts`（`isBuiltinWhiteBox`）、`gc_typeinfo.ts`、`gc_cycle_graph.ts`、`gc_guards.ts` 各写了一份，形式略有不同（`gc_guards` 只查 `structs`）；用户重定义内建名已由 `E0317` 拒绝，所以这是纵深防线，不影响结论，建议后端清债时合并成一处 |
| D339 后半 + 连带 A + D346 | **根本** | `effect_inferencer.ts` `aliasTable` 不再丢弃非 `STD_TAGS` 的 `std.*` 导入；Gate 1b 普通调用边与析构边共用 `dropEdgeGrant` |
| D340 #1 | **根本** | `sema/bound_alias.ts` `canonImplBoundsKey` / `canonImplBoundsSuffix` 是唯一的约束键生产者，合并、索引、借用、后端四处复用；`E0114` 配对校验仍走 `blueprint_signature.ts` 原逻辑 |
| D340 #2 | 方向是根本修法（单一图查询 `buildVisibleImplFilter`，没有平行表），**但规则 ③ 实现不完整（§4.1）**，需返工 | `module/package.ts` `buildVisibleImplFilter` |
| D340 #3 | **根本** | `call_sig.ts` 补写实例化注解，`gen.ts` 按 `std::std.mem:*` 身份直发；两处互为冗余（V6），不影响结论 |

新增 `TEMP(`：0；新增模块级可变状态：0（`E37` 16 项一致）。

## 6. 台账与提案状态核对

- `compiler.md` 中 `D339`、`D340`、`D346` 总览行只改短状态，详情卡片状态轨迹只追加“已修，待验收线关闭”，无删改 ✅。
- `P-36` 卷首与提案总表只追加 Phase 1.1 前端清障进度 ✅。
- 本轮结论为退回返工，**不追加“已验收”**；本轮只新增 `D350`、`D351` 两条（总览行 + 详情卡片）。

## 合并解冲突清单

合并提交 `69f9c491`（develop `41148229` 合入本单分支），两处冲突都只涉及文档：

| 文件 | 冲突原因 | 取舍与依据 | 验收核对 |
| :-- | :-- | :-- | :-- |
| `docs/design/specs/tests/regression_catalog.md` | develop 的 Wave 2 出口核对和本单都改了 E 项的实测记录列 | E15、E43 只有 develop 改过，取 develop；E16、E24 只有本单改过，取本单；E23、E25、E44 两侧都追加了实测，按“本单实测 → Wave 2 出口核对实测 → 更早记录”串联，数字原样保留 | `git show --cc` 逐行核对，与提交说明一致；主控 `--catalog` 一致 ✅ |
| `docs/ledger/compiler.md` | develop 给 D339 追加“Wave 2 出口延期”，本单追加“已修，待验收线关闭”，落在同一状态轨迹末尾 | 两行都保留，按时间先写 develop 的延期记录、后写本单记录；总览行取本单短状态 | `D339` 卡片轨迹三行齐全，无删改 ✅ |

## 必改清单（退回返工）

1. **补全规则 ③ 的位置条件**（`compiler/src/module/package.ts` `buildVisibleImplFilter`）：对每个经花括号 `pub import` 重导出的用户类型，同时记录它的定义模块和重导出链上经过的模块；规则 ③ 只在 impl 所在模块属于这组模块时放行。
2. **加语料锁住规则 ③ 的正反两面**：反例照 `H01`（impl 在私有导入的第三个模块，外部包调用报 `E0339`）；正例照 `H01p`（impl 在类型的定义模块，外部包接受且 run 断言返回值）。
3. **加语料锁住规则 ④**：正例照 `H10`（私有导入模块里的 `impl Clone for Foo`，外部包 `f.clone()` 接受且 run 断言返回值）。修完第 1 条后它只能靠规则 ④ 放行。
4. **重跑撤回变异并记录**：规则 ③、④ 分别改为恒假时，上面的新语料必须变红；同步更新 `regression_catalog.md` 的语料计数与任务日志。

## 需留意事项（告知）

1. 新登记 **D350**（基线既有）：跨包同一类型上不同 Trait 的同名方法，运行期分派到错误实现；单包同形写法报 `E0317`。
2. 新登记 **D351**（基线既有）：字面量 `str` 上的用户 Trait 方法运行期报未定义，修法在 `jrt.ts`，建议随 `D341` 同批。
3. 提醒：白盒“未被遮蔽”判断在 4 个文件各写一份，口径略有差异（§5），属结构债，建议后端清债时合并。
4. 提醒：`gen.ts` 实体键加约束后缀（V5）与 `call_sig.ts` 的 `swap` `noteCall`（V6）撤回后测试不变红，核对后属一致性改动与冗余修法，不要求补锁。

## 流程摩擦

1. 本轮补充第 2 条要求按决策 Q2 处理“验收线写入越界”，但决策单 `T-20261202-std-prep-frontend_Q2.md` 不在验收 worktree 里，看不到上一轮越界的具体文件；本轮按提示词列出的可写范围逐项自查后提交。
2. 验收 SOP §3 维度 2 要求测 `use pkg.{Item as Alias}` 这类导入重命名，现行文法不支持（报 `E0105`），只能改测不带重命名的成员导入。
