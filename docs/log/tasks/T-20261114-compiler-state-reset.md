# T-20261114-compiler-state-reset 任务日志

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收（只有验收线能写“已验收”）
- **来源：** [交接文档](../../handoff/T-20261114-compiler-state-reset.md)（用户 2026-11-14 同意：加统一复位与登记守卫后，平常验收的交叉校验不再逐条起进程）
- **分支：** `S2.2`，起点 `96495ffc`（`T-20261114-corpus-crosscheck-parallel` 验收通过之后）；**提交：** 实现 `b21b43f0`（`feat(compiler)`），文档提交在其后；未推送
- **性质：** 不改语言行为、不改检查器判定、不改语料与期望码；改 `compiler/src/`（复位入口）与 `tools/`。无结构设计卡（交接单：不适用）

## 1. 盘点（第 1 步；起点上重新实测，不是照抄交接单的清单）

用 `tools/state_scan.ts`（TypeScript 编译器 API + TypeChecker，规则写在文件头）扫 `compiler/src` 全部 66 个文件，另用 grep（顶层 `let/var`、顶层容器初值、`cache|memo`、顶层调用初值）交叉核对。结果 **15 项，与交接单清单逐项一致，没有多出来的**。纯常量表（`new Set([...])` 之类，只读、或只在加载期写）不算；对象字面量的值单例（`decl_check` 的 `BOOL` / `ISIZE` / `OPAQUE` 等）整体传递、没有写入，不算。

| # | 变量（`src/` 下） | 谁写 | 谁读 | 每次检查开头原本是否重设 | 跨检查残留的后果 | 处置 |
| :-: | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | `verify/type_names.ts` `activeNames` | `setActiveNames`（`buildIndex` 建索引、`installNameTable`、`gen.ts` 的 `withNames`） | `unameOfKey`、`nomName` 等全部类型名查询 | 是（建索引时重装），但 `checkFile` 第一个读之前没有保证 | 读到上一次的“键→唯一名”表，同名异源的唯一名可能串 | **复位**（空表） |
| 2 | `verify/borrow_cfg/build.ts` `opaquePaths`、`chainRefs` | `buildBorrowCfg` 开头赋值 | `isOpaquePath`、`opaquePath` | 是（每次 `buildBorrowCfg`） | 若有读发生在 `buildBorrowCfg` 之外，会读到上一次的节点集（对象身份不同，实际只是占内存） | **复位** |
| 3 | 同上 `enumNames`、`typeAliases`、`selfAlias` | `buildBorrowCfg` 开头重设；`selfAlias` 在 impl 体内临时设、finally 式还原 | 去糖与变体构造头识别 | 是 | 同上；`selfAlias` 若中途异常可能没还原 | **复位** |
| 4 | 同上 `narrowSeq` | `narrowBind` 递增；`buildBorrowCfg` 清零 | 窄化临时名 `__narrow_N` | 是 | 临时名随调用次数变化（S4 设计 §4.5 已指出） | **复位** |
| 5 | `verify/skip_audit.ts` `events` | `skip()` 追加；`resetSkips()` 清空（只有 `skip_gate` 工具在调） | `skipEvents` / `skipCounts` / `skipByRule`；`decl_check` 探阶段前后比长度 | **否** | 事件无限累加（占内存）；探阶段“skip 数不变”的断言用的是差值，不受影响；读累计数的工具（`soundness_matrix` 不经 `checkFile`）不受影响 | **复位** |
| 6 | 同上 `muteDepth` | `withSkipsMuted`（try/finally） | `skip()` | 否 | finally 保证成对，实际无残留；复位是兜底 | **复位**（归零） |
| 7 | 同上 `probeDepth` | `probeBegin` / `probeEnd`（**不是** try/finally） | `skip()`、`probing()`，所有探阶段效应入口 | **否** | 探阶段中途抛异常没走到 `probeEnd`，深度残留 > 0，之后的检查里 `skip()` 和一批效应入口被永久短路——**真实的跨检查泄漏路径**（目前语料里没触发） | **复位**（归零） |
| 8 | `verify/bounds_prover.ts` `SEQ` | `++SEQ`（事实序号时钟） | 事实与墓碑的先后比较 | 否 | 只有相对先后有意义，各次检查的事实表互不相通；残留无可见影响 | **复位**（归零） |
| 9 | `frontend/rd_parser.ts` `defaultRegistry` | `getRegistry()` 惰性建 | 解析器全部 | 否（惰性缓存） | 由生成式特性表一次建成、之后只读；无可见影响 | **复位**（置 null，下次重建；重建开销在交叉校验总耗时里测不出） |
| 10 | `core/lower.ts` `memo`（WeakMap） | `lowerAny` | `lowerAny` 命中 | — | 键是每次 `loadFile` 新解析的 AST 节点，不会被下一次检查命中 | **豁免**（理由见 §2） |
| 11 | `verify/decl_check.ts` `typedCore`（WeakSet） | `checkDeclRules` 末尾 | `gen.ts` 判断 Core 是否已定型 | — | 键是本次检查降级出的 Core 文件对象 | **豁免** |
| 12 | `resolve/stamp_package.ts` `stamped`（WeakMap） | `stampPackage` | `stampPackage` 命中 | — | 键是每次 `loadPackage` 新建的包对象 | **豁免** |

（登记表按文件分组，复位项 12 个变量、豁免 3 个，合计 15。）

**豁免理由**：这三张表以每次检查新建的对象为键——`checkFile` 每次都重新 `loadFile` / `loadPackage`，没有跨检查的包缓存（`module/package.ts` 顶层无状态，扫描确认），所以上一次的条目不会被命中，并随键回收；而且**不能清空**：同一进程里“检查 → 生成 → 运行”之间可能穿插别的检查，`gen.ts` 用 `typedCore.has(inp.ast)` 判断已定型，`coreOf` 靠 `memo` 保持“同一 AST 降级出同一个 Core 对象”，清空会断开这两处的对应。

## 2. 做了什么

- **统一复位入口：** 新增 `compiler/src/state_reset.ts`：`STATE_REGISTRY`（单一登记处）与 `resetCompilerState()`。5 个模块各导出复位函数（`resetSkipAuditState`、`resetBoundsProverState`、`resetTypeNamesState`、`resetBorrowCfgState`、`resetParserRegistry`），复位后的值与声明处的初值写成同一个表达式。`check_file.ts` 的 `frontendRun`（`checkFile` 与 CLI 共用）每次检查开头调用——放在 `frontendRun` 而不是 `checkFile`，CLI 路径与进程内路径走同一个入口。
- **登记守卫（E37，并入回归为新项）：** `tools/state_scan.ts`（扫描）+ `tools/state_guard.ts`（比对），`regress.ts` 增 `E37`。红的情形：扫到未登记；登记了但扫不到；复位函数体里没有写到登记的变量（登记表同时记函数名与函数引用，守卫按名字在文件里找函数、查它写到哪些标识符，所以“登记了却漏复位这一项”也会红）；豁免没写理由。`--self-test` 用临时夹具验证每种形态“会报 / 不会报”共 18 项。
- **交叉校验（`spec_corpus.ts`、`regress.ts`）：** 平常 `--cross-check` = 进程内顺序、倒序、3 个固定种子（20261114、20260901、7，mulberry32 + Fisher–Yates）的随机排列，共 5 遍，以顺序一遍为参照逐条比对；**不再逐条起进程**。逐条起进程改为 `--cross-check --with-cli`；`regress --full --with-cli` 对应（单用 `--with-cli` 报用法错误，退出 2）。摘要最后一行写明几遍、各遍名字与是否含逐条起进程；`--dump` 按遍输出 `fwd` / `rev` / `perm<种子>` / `cli`。
- **规则文档：** 实施 SOP §5 G4 之后的“`--full` 归验收线”整段与 §6 第 6 条表和说明、回测清单（E37 行与 E16x 说明）、架构指南新增 §2.8。

### 扫描规则覆盖与扫不到的形态（写在 `state_scan.ts` 文件头，这里摘要）

覆盖：顶层 `let/var`；顶层 `const` 容器（`new Map/Set/WeakMap/WeakSet/Array`、数组 / 对象字面量、`Object.create`）在**运行期上下文**里被写入（`.set/.add/.push/.clear/…`、属性 / 下标赋值、`++`、`delete`）或逃逸（对象字面量单例只认写入）；`const x = new <自定义类>()`；立即调用的闭包里有 `let` / 容器；类的非 `readonly` 静态字段；函数体里对 `globalThis` / `process` 的写入。
**扫不到**：① 实例内部状态（`instance` / `iife` 形态只能整体登记，不知里面有什么）；② `require` / 动态 `import()` 得到的对象、对第三方对象（除 `process.env`）的写入；③ 只在加载期写、之后只读的表（有意不算）；④ `tools/`、`tests/`、`runtime/` 不在扫描范围（`runtime/` 是参考执行运行时，每次执行自建上下文）；⑤ 挂在 AST 节点字段上的缓存（节点随检查重新解析，不是模块级）；⑥ 经别名把容器传给另一个函数后在那里写入——按“逃逸”保守算状态，但**对象字面量初值**的常量不认逃逸（为让 `BOOL` 这类类型单例不误报），这一类的经别名写入扫不到。

## 3. 验证（日志数字都是提交态 `b21b43f0` 的导出副本上的实测，机器：2 核）

| 项 | 结果 |
| :-- | :-- |
| 1. 等价性（起点 vs 改后，带逐条起进程的完整交叉校验） | 起点（`96495ffc` 的工作树）`--cross-check --dump`：991 条差异 0，203.5 秒；改后 `--cross-check --with-cli --dump`：991 条 × 6 遍差异 0，194.7 秒；**两份导出里 `fwd` / `rev` / `cli` 三列 991 条逐条相同**，3 个随机排列与顺序遍也逐条相同。注意：起点上本来就没有可见差异——复位是把“应当无残留”变成“结构上保证无残留”，不是修了一个已暴露的缺陷 |
| 2. 撤回变异（导出副本，每刀单独做，副本已删） | 见下表 |
| 3. 耗时 | 平常 `regress --full`：**总耗时 80.5 秒，E16x 5.2 秒**（5 遍；E37 3.4 秒；37 / 37）。`regress --full --with-cli`：总耗时 120.4 秒，E16x 47.0 秒（并发 2，继承 Node 编译缓存）。直接跑 `spec_corpus --cross-check --with-cli`（无编译缓存）194.7 秒。对照：起点全量 `regress`（无 E37、无 `--full`）78.3 秒、36 / 36；交接单目标“平常交叉校验约 10 秒”实测 5 秒量级，达标 |
| 4. G4（导出副本） | `regress --full`：37 / 37（+ cross-check ✅）；`regress --catalog`：309 / 309 一致；`tsc`（E19）0 错误；补丁指标（`docs/tests/patch_census.py compiler <起点副本>/compiler`）：S 47、F 21、T 6、R 262、W 99、K 34、G 9，**与起点相同，增减 0**；fuzz 新种子 `--n 3000 --seed 20262801`：健全性缺陷 0（内存）/ 0（类型），变异后不可达语句变多的变异体 0 |

### 撤回变异（第 2 步“复位有效”与守卫）

在 `skip_audit.ts` 里人为种一处残留：`probing()` 在 `events.length >= 400` 后恒为真（累积的 skip 事件多了，探阶段短路逐步生效，结果随检查顺序变化）。

| # | 变异 | 期望 | 实测 |
| :-: | :-- | :-- | :-- |
| M1 | 只种残留，复位照常 | 交叉校验仍绿（复位把残留清掉） | **绿**：991 条 × 5 遍差异 0 |
| M2 | 种残留 + 删掉 `frontendRun` 里的 `resetCompilerState()` 调用 | 进程内顺序 / 倒序 / 随机排列的比对变红 | **红**：829 条差异，退出码 1 |
| M3 | 种残留 + `resetSkipAuditState` 里不清 `events`（调用保留） | 交叉校验变红 | **红**：829 条差异 |
| M4 | 只删 `resetSkipAuditState` 里的 `events.length = 0`（不种残留，调用保留） | E37 变红（复位函数没写到登记的变量） | **红**：`复位函数 verify/skip_audit.ts#resetSkipAuditState 没有写到登记的变量 events` |
| M5 | `type_names.ts` 末尾新加未登记的模块级 `let` | E37 变红 | **红**：`未登记的模块级状态：verify/type_names.ts#leakyCounter` |
| M6 | 新加顶层 `const seenNames = new Map()`，函数里 `.set` | E37 变红（container 形态） | **红**：`verify/type_names.ts#seenNames（container）` |
| M7 | 把 `defaultRegistry` 整体改名 | E37 变红（登记过期 + 复位函数漏写） | **红**：3 条（登记了但扫描不到、未登记、复位函数没写到） |
| M8 | 扫描器里停用 container 形态 | 守卫自检变红 | **红**：自检失败，且三个 WeakMap/WeakSet 豁免项变成“登记了但扫描不到” |

M1 说明“残留确实会让进程内检查出差异、而复位消除了它”；M2/M3 说明随机顺序校验在复位缺失 / 失效时能抓到；M4～M8 说明守卫的各条红规则都咬得住。

## 4. 修法性质与指标

- **修法性质：** 根本解决 1 项（模块级状态的统一复位 + 登记守卫，从源头保证进程内连续检查与逐条起进程等价）；补丁 0；临时措施 0（没有新登记、没有退役）。3 项 WeakMap/WeakSet 豁免是有理由的登记，不是临时措施。
- **补丁指标增减：** 0（§3 第 4 项）。

## 5. 没做 / 交接

- 没有把模块级状态重构成按检查传递的上下文对象（交接单“不做什么”）；没有改检查器判定、语料、期望码；没做回归项之间并发。
- **进程内调用不经 `frontendRun` 的路径不会复位：** `checkModule` 直接调用的工具与测试（`soundness_matrix`、`skip_gate`、`tests/sema/*`）仍靠它们自己的重设；本单只保证 `checkFile` / CLI 入口。要把复位前移到 `checkModule` 需另议（会影响 `skip_gate` 等依赖累计 skip 的工具）。
- 验收线请在导出副本上跑 `regress --full --with-cli`。注意两点：① 本机 `regress --full --with-cli` 里交叉校验 47.0 秒、直接跑 `spec_corpus` 194.7 秒，差别在 Node 编译缓存（`regress` 默认继承 `.jenny-cache/node-compile`），不是行为差异；② 起点等价性的“起点”导出是起点工作树上跑的 `--dump`（旧口径的三列键），与改后的 `fwd` / `rev` / `cli` 三列逐条比对。
- 提交号：实现 `b21b43f0`；声称关闭的验收项：交接单“验证”1～4；G2 红格：无矩阵 / 语料新增（工具类改动），先红由撤回变异 M2～M8 承担。
