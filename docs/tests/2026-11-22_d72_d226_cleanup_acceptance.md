# T-20261122-d72-d226-cleanup 独立验收报告（D72 `withSkipsMuted` 退役 + D226 被导入模块解析错透传）

- **验收线：** claude-acceptance（`opus-high`），2026-11-22，编排批次 `B-20261122-s2-wave0`
- **验收对象：** `orch/T-20261122-d72-d226-cleanup` @ `4bef7753`（相对 merge-base `3eb69181`，改动 34 个文件）；导出副本 `git archive`，无 `.git`
- **结论：** 退回返工（1 轮小返工）。核心修复成立，两项均判定为根本解决；但撤回变异显示两处附带改动没有任何测试锁住（漏测），按验收 SOP §4 第 3 条退回补锁。另外验收中发现 **1 个既有健全性缺陷 `K01`**（不是本单引入，同一文件内就能复现），按 SOP §5 第 4 条挂红交用户裁定是否登记、何时排期。

---

## 1. 导出副本门禁实测（主控确定性事实，原样引用，验收线未重跑）

| 指标 | 实测 |
| :--- | :--- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `S 51 / F 22 / T 6 / R 271 / W 103 / K 36 / G 9` |
| `impact_scan` | 可比文件 4039 个；预测清单之外的变化 0 处（预测来源：任务日志 `impact-predict` 代码块） |
| 新种子 `fuzz` | 种子 `20280005`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

**与实施方自报数字核对：**

- `regress` 40/40、`--catalog` 一致：与日志相符（实施方另跑了 `--with-cli`，本线按 SOP §2.2 不跑）。
- `patch_census` 七列与日志里的基线值（第 0 步 §1）和提交态值完全相同，日志写的 `+0` 成立。
- `impact_scan`：4039 个可比文件、预测外变化 0，与 `impact-predict`（只有 `d226_dep_jni_parse_error/case.jn` 转为拒绝）相符。
- `fuzz`：`20280005` 是 `docs/tests/fuzz_seeds.json` 里的 `next_seed`，但实施方自检时**已经用这个种子跑过**（日志“验证 §2”）。所以这次 fuzz 不算独立于实施方的新种子，下次分配时应顺延（只是备注，不影响结论）。
- 补充实测：既有探针 `d226_dep_jni_parse_error/case.jn` 在 `jenny check` 和 `jenny run` 下都是退出码 1，报 `a.jni:4:11 [E0105_JNI_PARSE_ERROR]`；在 `compiler/` 下 `grep withSkipsMuted|muteDepth` 结果为空。

## 2. 五维留出探针（实施前未公开）

脚本是 [`2026-11-22_d72_d226_cleanup_probes/run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-22_d72_d226_cleanup_probes/run_probes.mjs)，用法 `node … <仓库根>`。每个探针在系统临时目录里单独落成一个包目录，跑完即删。D72 用的依赖夹具 `HOLD_DEP` 单独 `check` 零诊断，是合法程序。夹具里的 `wrap(h) -> str { return h.get() }` 经方法调用返回视图，流摘要必须拿到定型后的 `inst` 才能求准。反例都用 `run --unchecked` 确认运行期真有违例（`UAF`），排除误报。

**提交态实测：17/17 通过**；另有 `K01` 一项记录为既有缺口。

| ID | 维度 | 构造 | 期望 | 实测 |
| :-: | :--- | :--- | :--- | :--- |
| H01 | 1 本地·D72 | 整体导入 + `dep.wrap(dep.Holder{..})` 后改宿主 | `E0202` 恰 1 条，落点 `bad.jn:6`；`--unchecked` 下 UAF | ✅ |
| H02 | 1 本地·D72 正例 | 同上，不改宿主 | check 零诊断，`run --fn good` 通过 | ✅ |
| H03 | 2 成员重导出·D72 | 外部包门面写 `pub import lib.inner.{Holder, wrap}`，调用方写 `import lib.{Holder, wrap}` 后用裸名 | `E0202` 恰 1 条 | ✅ |
| H04 / H04p | 3 跨包模块限定·D72 | `[dependencies]` 外部包（配对 `mod.jni`/`mod.jn`），`lib.wrap(lib.Holder{..})` | 反例 `E0202` 恰 1 条 + UAF；正例零诊断且 run 通过 | ✅ / ✅ |
| H05 | 4 同名异源·D72 | 入口自有 `struct Holder` + `fn wrap(h) -> i64`，与 `dep.Holder` / `dep.wrap` 同名，成对同构 | 本地版改宿主合法；依赖版 `E0202`，恰 1 条，落点 `pair.jn:14` | ✅ |
| H06 | 5 配对·D72 | 同包配对依赖 `dep.jni` + `dep.jn`，成员导入 | `E0202` 恰 1 条 | ✅ |
| H07 | 5 方法链·D72 | 依赖 `wrap2 → h.get2() → self.get()`，两级方法调用 | `E0202` 恰 1 条 | ✅ |
| H08 | 2 两种导入并存·D226 | `import case.a.{f}` 与 `import case.a` 同时写，`a.jni` 语法错 | 恰 1 条 `E0105_JNI_PARSE_ERROR`，落点 `a.jni:4`，零级联；run 拒绝 | ✅ |
| H09 | 3 门面重导出·D226 | 只写 `import lib`，门面 `pub import lib.inner`，`inner.jn` 语法错 | 只有 `E0105_JN_PARSE_ERROR`（落点 `inner.jn`），无 `E0347` | ✅ |
| H10 / H11 | 4 同名异源·D226 | 本包 `case.a` 干净、依赖包 `lib.a` 破损；分别导入其一 | 导入 `case.a` 零诊断；导入 `lib.a` 报 `E0105`，落点 `lib/a.jni:3`，无 `E0347`/`E0504` | ✅ / ✅ |
| H12 | 1 隔离·D226 | 破损模块只被未导入的兄弟模块 `unused` 导入 | 零诊断 | ✅ |
| H13 | 5 `module` 头盲区 + 成员导入·D226 | `sub/a.jni` 的 `module` 行损坏，入口写 `import case.sub.a.{f}` | `E0105` 落点 `sub/a.jni:2`，无 `E0347` | ✅ |
| H14 | 5 词法错·D226 | 被导入的 `a.jn` 有未闭合字符串 | `E0105_JN_PARSE_ERROR` 落点 `a.jn:3` | ✅ |
| H15 | 5 入口为 `.jni`·D226 | 直接 `check case.jni`，它导入的 `b.jni` 有语法错 | `E0105` 落点 `b.jni:3` | ✅ |
| H16 | 3 多级传递·D226 | 跨包 `app → lib.a → lib.b`，`lib/b.jn` 语法错 | 只有 `E0105_JN_PARSE_ERROR`，落点 `lib/b.jn:2` | ✅ |
| K01 | 既有缺口 | 见 §5 | 本应报 `E0202` | ❌ check 放行，`--unchecked` 下 UAF |

探针设计期的两点更正（是本线写错了探针，不是实施问题）：① 视图生命周期按词法作用域算，`val d = …; d.get(); b = …` 在同一文件里也报 `E0202`，所以“读完再改宿主”不能当正例；② 解析器不接受 `import a.b as x`，D72 和 D226 的“重命名导入”维度改用成员重导出和两种导入写法并存来覆盖。

## 3. 撤回变异（本线独立 5 刀，每刀在临时副本只动一处）

脚本是 [`2026-11-22_d72_d226_cleanup_probes/withdrawal_mutations.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-22_d72_d226_cleanup_probes/withdrawal_mutations.mjs)，用法 `node … <仓库根> <M1..M5>`。

| 刀 | 撤回点 | 实测 | 判定 |
| :-: | :--- | :--- | :--- |
| M1 | `sema/check.ts` 去掉依赖实现的 `checkDeclRules(depImpl, …)` | 探针 H01、H03、H04、H05、H06、H07 共 6 个变红（check 退出 0，悬垂视图被放行）；`flow_summary_tests` 中 T40、T41、T42 变红 | ✅ 精准变红。也说明在合法程序上，原来未定型的摘要确实放过了跨模块悬垂视图（H01、H04 在 `--unchecked` 下 UAF），D72 修复对健全性是实质性的 |
| M2 | `sema/check.ts` 定型依赖时不传 `nameFiles`（唯一名表回到依赖自己的文件集） | 探针 17/17 仍通过；T40–T46 全部仍通过 | ❌ **漏测**：第 0 步补充 2 为对齐唯一名表做的 `nameFiles` 透传（`decl_check.ts`、`decl_check/context.ts`、`decl_check/decl_index.ts`）在任何已测场景下都没有可观察效果。日志说“新增 T42 锁死”不准确：T42 只在 M1 下变红 |
| M3 | `importedParseDiagnostics` 直接返回 `[]` | 探针 H08、H09、H11、H13、H14、H15、H16 共 7 个变红（退回零诊断或出现假 `E0347`/`E0504`）；T44、T45 变红 | ✅ 精准变红 |
| M4 | `check_file.ts` 令 `depParseBlocked = false`（保留透传、撤掉阻断） | H09、H11、H13 变红（多出假级联 `E0347`、`E0504`）；T45 变红 | ✅ 精准变红 |
| M5 | `corpus.ts` 的 `checkerVerdict` 不再消费 `importedParseDiagnostics` | `spec_corpus --strict` 退出 0（1729/1729）；`ref_exec`（E23）退出 0，健全性缺陷 0/0 | ❌ **漏测**：第 0 步补充 4 要求的 `checkerVerdict` 同口径分支，现在只有实施方一次性的手工实测（日志里“N13/N14/N15 为 `parse ['E0105']`”），没有任何门禁或单测锁住 |

实施方报的 4 刀（日志“验证 §3”）中，刀 1、刀 2、刀 3 与本线的 M1、M3、M4 是同一类撤回，结论一致。刀 4（撤 `matchBrokenImport`）本线没有重复，但 H13 覆盖了同一盲区的成员导入形态。

## 4. 修法性质独立判定（实施 SOP §4.1）

| 项 | 本线判定 | 规则唯一定义处 | 说明 |
| :--- | :--- | :--- | :--- |
| D72 | **根本** | `sema/check.ts` 依赖流摘要循环（`checkModuleReport`） | 依赖实现先由同一套 `resolveModule` + `checkDeclRules` 定型，再求 `FlowImpl`。`withSkipsMuted` / `muteDepth` 删除干净，`state_reset.ts` 同步；`typedCore` 是已登记豁免的既有 WeakSet，没有新增模块级状态。`jenny run` 每次另起 `loadPackage` + `parseSource`，与 check 的 AST 对象不共享，所以“同一对象只定型一次”不会把 check 侧唯一名表带进生成侧 |
| D72 附带：`nameFiles` 透传 | 不构成补丁，但**未锁住** | `verify/decl_check/decl_index.ts`（`installNameTable(nameFiles ?? files, …)`） | 目的是与 `borrow_cfg/build.ts` 用同一张表，方向正确，没有新增平行表；M2 证明现有测试锁不住它，见返工条目 2 |
| D226 | **根本** | `module/package.ts`：`parseRawModuleFile` 保留诊断，单一入口是 `importedParseDiagnostics` | `check_file.ts` 与 `corpus.ts` 都消费同一入口，没有按文件名或码的特判；`W*` 警告在源头过滤，两处判定口径等价 |
| D226 附带：`matchBrokenImport` | 根本（附结构风险备注） | 同上，入口内部 | 只对 `e.unresolved !== undefined` 的真实导入边反查带 `parseDiags` 的模块，符合补充 1 的要求（不建新表、不特判）。但它在入口内**重写了一份“导入路径 → 包内相对路径”的候选规则**（`std` / `[dependencies]` 别名 / 包短名），与装载器的导入解析是两份实现，日后导入解析规则一变就可能漂移。这次不退回，建议后续登记为结构债：理想做法是装载器在解析导入边时直接把“落到哪个破损模块”记在边上 |

## 5. 新发现：既有健全性缺陷 `K01`（非本单引入）

- **现象：** 临时结构体字面量经 `ToDyn` 擦除后作实参，被调函数经 `dyn` 分派返回视图，`jenny check` 零诊断放行。在 `run --unchecked` 下运行期报 `[UAF] 字符串缓冲已释放`。最小复现（单文件，`K01` 探针）：`fn via_dyn(t: dyn Tr) -> str { return t.name() }`，调用方写 `val v: str = via_dyn(Holder { s: buf.as_str() })`，接着 `buf = String.from_str("x")`，再 `return v.len()`。
- **定界（同一文件内实测）：** 把临时值换成具名局部（`val h = Holder{..}; via_dyn(h)`）→ 报 `E0202`；不经 `dyn`（`via_plain(Holder{..})`，形参是 `Holder`）→ 报 `E0202`；只有“临时值 + 实参位 `ToDyn` 擦除 + 被调经 dyn 分派返回视图”这一组合漏报。跨模块写法（依赖 `via_dyn`）结论相同。
- **归属：** 单文件即可复现，不经过本单改的依赖摘要路径，所以**不是本单引入**，也不在本单范围内。在 `docs/ledger/compiler.md` 里没有找到对应条目（已查 D1、D3、D8、D9、D19、D36 等 dyn 相关行）。
- **处理：** 验收线在编排模式下只能写 `docs/tests/` 和交接单，没有改台账。建议由用户裁定后新增一条 D 条目，归“检查器·dyn 擦除实参的视图来源”，锁死用例取 `K01`。计入 `metrics.soundness_defects = 1`。

## 6. 其他核查

- **台账只追加：** `D72` 行状态列为“待处理（临时措施在用） → **已修，待独立验收**”，`D226` 行为“开放（Minor） → **已修，待独立验收**”，原文保留。导出副本没有基线对照，其他行是否未动由主控 `preflight` 第 7 项负责，本线没有独立 diff。
- **口径变更声明：** 日志“做了什么 §1 补充 3”写明了按 `D72` 已登记的退役条件撤回 2026-11-11 静音裁定，四类 census 也给了全部单元和被接受单元的前后值，符合第 0 步补充 3。
- **测试夹具质量（建议，不强制）：** T40、T41 的依赖夹具 `pub fn erase(x: Boxed) -> dyn Tr { return x }` 单独 `check` 时自身报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`，不是合法程序（第 0 步 §1.1 第 3 条所说的“真实漏洞”原型也用的这个夹具）。锁住的调用方行为仍然正确，M1 下照样变红；但建议换成本报告 `HOLD_DEP` 这类单独也合法的夹具，以免日后依赖诊断策略一变，测试的意义跟着走样。
- **范围外遗留：** `docs/rules/compiler_architecture_guide.md:139` 关于 `withSkipsMuted` 的旧说明，实施方已列入“没做”，同意另行同步。

## 7. 返工必改清单

1. **锁住 `corpus.ts` 同口径分支（M5 漏测）：** 新增单测（如放在 `tests/core/typed_core_tests.ts` 或 `tests/runtime/exec_tests.ts`，这两处已经 import `checkerVerdict`），对 `E0105-N13`、`E0105-N14`、`E0105-N15` 这类导入闭包破损的目录单元断言 `checkerVerdict` 返回 `verdict: "parse"`、`codes: ["E0105"]`，再对 `E0105-P2` 断言 `accepted`。要求本报告 M5 撤回后这个测试变红。
2. **`nameFiles` 透传二选一（M2 漏测）：** (a) 构造一个“依赖定型不用被检单元唯一名表就会出错”的用例，要求撤回 `sema/check.ts` 传给 `checkDeclRules` 的 `nameFiles` 后变红；或者 (b) 实测确认没有可观察效果后，撤掉 `checkDeclRules` → `createDeclCheckCtx` → `buildIndex` 的可选参数透传。两种做法都要更正任务日志里“新增 T42 锁死”的表述（T42 锁的是依赖定型本身，即 M1）。
3. 返工只需要补跑上面两项相关的测试，加上 `regress` 全量和 `--catalog`；不需要重做第 0 步。

## 8. 交用户裁定

- `K01` 既有健全性缺陷（§5）：是否新增台账条目、排到哪一单。它不阻塞本单，但按 SOP §5 第 4 条，出现任何健全性缺陷都要挂红交用户。
- **裁定结果（2026-11-22，决策单 `decisions/T-20261122-d72-d226-cleanup_Q1.md`）：** 用户选 A。确认 K01 是既有缺陷，不阻塞本单，另行登记台账排期；实施方按 §7 完成 M5、M2 两项小返工。

---

## 9. 返工复核（验收对象 `b1debd0f`）

- **验收线和时间：** claude-acceptance（`opus-high`），2026-11-22
- **复核结论：** 已验收（附备注）

### 9.1 主控确定性事实（原样引用，本线未重跑）

| 指标 | 实测 |
| :--- | :--- |
| 验收对象 | `b1debd0f`（相对 merge-base `3eb69181`，改动 40 个文件） |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `S 51 / F 22 / T 6 / R 271 / W 103 / K 36 / G 9`（与首轮相同） |
| `impact_scan` | 可比文件 4039 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `20280006`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

`patch_census` 与 `impact_scan` 都和首轮完全一致，符合实施方“返工只改 2 个测试文件、不动编译器源码”的说法。首轮导出副本已经清理，本线没能对 `compiler/src` 逐文件比对，这一点以主控两项指标为准。

### 9.2 返工条目逐项核对（本线在 `b1debd0f` 导出副本上实测）

| 返工条目 | 实施方做法 | 本线复测 | 判定 |
| :--- | :--- | :--- | :--- |
| ① M5：锁住 `corpus.ts` 同口径分支 | `tests/core/typed_core_tests.ts` #21（属 E31）：`E0105-N13`/`N14`/`N15` 断言 `parse` / `["E0105"]`，`E0105-P2` 断言 `accepted` / `[]` | M5 撤回后 `typed_core_tests` 退出 1，报“`E0105/E0105-N14` 应判 parse，实得 rejected (`E0347_UNDECLARED_NAME`, `E0504_UNEXPORTED_MODULE`)”。`spec_corpus --strict` 与 `ref_exec` 仍是 0（这两个本来就不负责这一项，现在由 E31 锁住） | ✅ 已锁 |
| ② M2：`nameFiles` 透传二选一 | 选方案 (a)：新增 `flow_summary_tests` T47。依赖 `dep.jn` 有泛型 `Box<T>`，两个不相交特化 `Box<i64>.mk`（返回 static）与 `Box<bool>.mk`（返回借用）；入口也声明同名 `Box<T>`。反例断言 `E0202`，正例（`wrap_static` 后改宿主）断言零诊断；依赖夹具单独检查断言零诊断 | M2 撤回后只有 T47 变红，T40–T46 仍通过，变红位置和撤回点完全对应。读代码确认 T47 的依赖单独合法，正例同时防住了“挑错候选导致误拒”的反方向 | ✅ 已锁；日志里“T42 锁死”的表述已更正（任务日志“返工记录”第 2 条） |
| 建议：T40/T41 夹具 | 改成持 `Vec<i64>` 的非平凡类型，并断言依赖单独检查零诊断 | 读代码确认 T40 的依赖为 `Boxed { items: Vec<i64> }`，有零诊断断言；M1 下 T40、T41 仍变红 | ✅ 已采纳 |

### 9.3 回归复测

- **留出探针 `run_probes.mjs`：** 17/17 通过；K01 现状不变（check 放行，`--unchecked` 下 UAF），属于已裁定的既有缺口。
- **撤回变异复测：** M1 → 探针 H01、H03、H04、H05、H06、H07 变红，`flow_summary_tests` 中 T40、T41、T42、T47 变红；M2 → 只有 T47 变红；M5 → E31 `typed_core_tests` #21 变红。M3、M4 涉及的源码和测试在返工中没有改动，首轮结论（§3）沿用。
- `withdrawal_mutations.mjs` 的 M5 新增了一条 `typed_core_tests` 腿，方便日后复跑。

### 9.4 修法性质与遗留

- D72、D226 的修法性质维持 §4 的判定：都是**根本解决**。返工只补测试，没有引入补丁或临时措施。
- **遗留（不阻塞，交后续）：** ① K01 按 Q1 另行登记台账（本单范围外，验收线没写台账）；② `matchBrokenImport` 在入口内另写了一份导入路径候选规则，建议登记为结构债；③ `docs/rules/compiler_architecture_guide.md:139` 的 `withSkipsMuted` 旧说明待同步；④ 台账 `D72`/`D226` 两行的状态，由合入闭环追加 “→ **已验收（根本）**”。
