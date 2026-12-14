# T-20261202-builtin-prep-3 任务日志（`Builtin-Prep-3`，`P-37` 收官）

- **任务 ID**：`T-20261202-builtin-prep-3`（串行批次 `B-20261202-builtin-prep` 第 3 单 / 收官单）
- **基准 `HEAD`**：`34bdd520`（分支 `orch/T-20261202-builtin-prep-3`，对照 `develop` `d497e46b`；依赖 `T-20261202-builtin-prep-2` 已合入）
- **当前状态**：📋 第 0 步设计卡完成，待核对线确认后进入实施
- **交接单**：[`docs/handoff/T-20261202-builtin-prep-3.md`](../../handoff/T-20261202-builtin-prep-3.md)
- **落实提案**：[`P-37 v2`](../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 第 3/3 步全案收官（§3.1、§3.3、§3.6 前半、§6 第 3 片、附录 C.2 #1、附录 D `P37-Q1 = 1A`/`P37-Q3`/`P37-Q6`/`P37-Q8 = A`）与 [`P-36 v2`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)（`P36-Q3 = 方案 C` 第二层 `D341` 分派）
- **关联台账**：关闭 [`BG1`](../../ledger/builtin_gaps.md#bg1)、[`BG3`](../../ledger/builtin_gaps.md#bg3)、[`BG6`](../../ledger/builtin_gaps.md#bg6)、[`D335`](../../ledger/compiler.md#d335)、[`D336`](../../ledger/compiler.md#d336)、[`D337`](../../ledger/compiler.md#d337)、[`D338`](../../ledger/compiler.md#d338)、[`D341`](../../ledger/compiler.md#d341)；推进 [`BI1`](../../ledger/builtin_inherent_impl.md#bi1)（追加 `D341` 已打通）；为观察项 [`AF1`](../../ledger/ai_friction.md#af1) 挂载 `E0106` 精确 `fixRecipe`（`AF1` 保持“观察中”）

---

## 0. 第 0 步设计卡

### 0.1 实时 `HEAD` 触点扫描与流水线逐阶段核对

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段流水线逐段核查（基准 `34bdd520`），确认**零新增平行状态表、零新增模块级可变状态（`E37` 零新增，`runtime/` 严守无顶层可变实例）、零按裸名索引的第二张表**：

| 流水线阶段 | 涉及触点（`文件:行号`） | 现状实测核对结论 | 本单是否修改 |
| :--- | :--- | :--- | :---: |
| **0. 单一真值源与规范卷** | `library/builtin/vec.jni` (`:17-98`)<br>`library/builtin/scalars.jni` (`:1347-1396`)<br>`library/builtin/slots.jni` (`:16-60`)<br>`library/builtin/arena.jni` (`:115-162`)<br>`docs/design/specs/core/01_types.md` (`:114-144` §2)<br>`docs/design/specs/core/02_ownership_and_borrowing.md` (`:278-298` §3.5, `:336-361` §4.3)<br>`docs/design/specs/core/03_views_and_origin.md` (`:138-167` §3.2/§3.3)<br>`docs/design/specs/surface/03_stdlib_surface.md` (`:48-68` §2–§3)<br>`docs/design/specs/next/09_attributes_registry.md` (`:29`)<br>`docs/design/specs/next/10_builtins_registry.md`（生成物）<br>`docs/design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md` & `proposal/README.md`<br>`docs/design/specs/tests/regression_catalog.md` | 1. `vec.jni` 缺 `swap` / `as_mut_slice`；`scalars.jni` `Slice<T>` 缺 `swap`，`Array<T, N>` 缺 `swap` / `as_mut_slice`；<br>2. `slots.jni` 缺 `set` / `swap_slots` / `clear` 及 `index_place` / `index_mut_place`；<br>3. `arena.jni` `ArenaStr` / `ArenaSlice<T>` / `ArenaMutSlice<T>` 缺 `slice_range`（`ret_view = "none"`）；<br>4. `next/09:29` `@builtin` 参数说明未列 `builtin_op` 的 `ret_view = "none"`（改后同步跑 `attr-sync`/`attr-check` 验证 `compiler/src/attributes/registry.gen.ts`）；<br>5. 全案 3 步收官须把 `P-37` 卷首与 `proposal/README.md` 改为“实施完成，待独立验收”。 | ✅ 修改真值源 + 规范卷，`builtin-sync` / `attr-sync` 同步生成物 |
| **1. 前端解析与门禁** | `compiler/src/frontend/rd_parser.ts` (`:1819-1839`)<br>`compiler/src/attributes/registry.gen.ts`（`attr-sync` 生成物） | `rd_parser.ts:1831` 对 `@builtin(builtin_op)` 的 `ret_view` 仅放行 `"selfIn" \| "selfPlace" \| "static"`，拒绝 `"none"`；需仅对 `op === "slice_range"` 放行 `"none"`（其他 `op` 与 `builtin_fn`/`method_meta` 继续拒绝 `"none"`）。不新增关键字或语法产生式。 | ✅ 仅放开 `rd_parser.ts:1831` `slice_range` `ret_view = "none"` |
| **2. 内建同步与前置条件管线** | `compiler/src/core/builtin_precond_hosts.ts` (`:9-65`)<br>`compiler/src/sema/builtin_sync.ts` (`:753-839`, `:1778-1806`)<br>`compiler/src/sema/builtin_index.ts` (`:70`, `:289-295`)<br>`compiler/src/sema/builtins.ts` & `builtins*.gen.ts`（生成物） | 1. `builtin_precond_hosts.ts` 已登记 `Vec`/`Slice`/`Array`/`SlotBuf`；<br>2. `builtin_sync.ts:770-835`（G-37 失败关闭）尚不识别 4 类新增 `requires` 形态：`0 <= i && i < self.len() && 0 <= j && j < self.len()`（`Vec`/`Slice` `swap`）、`0 <= i && i < N && 0 <= j && j < N`（仅 `Array` `swap`）、`0 <= idx && idx < self.cap()`（仅 `SlotBuf` `set`）与 `0 <= i && i < self.cap() && 0 <= j && j < self.cap()`（仅 `SlotBuf` `swap_slots`）；须增 `index_lt_cap` 规则并在 `builtinPreconditionEntries` 显式分类；<br>3. `builtin_sync.ts:1794-1806` 与 `builtin_index.ts:291` 须允许 `op === "slice_range"` 在 `meta?.kind === "ref_ctor"` 宿主上使用 `ret_view = "none"`（非 `ref_ctor` 宿主标 `"none"` 继续报错）。 | ✅ 修改同步管线，`builtin-sync` 生成 `builtins*.gen.ts` |
| **3. 静态检查（`decl_check` / `borrow_cfg` / `ownership_checker`）** | `compiler/src/verify/decl_check/decl_index.ts` (`:246-271`, `:418-461`)<br>`compiler/src/verify/decl_check/member_access.ts` (`:71-81`, `:170-201`, `:250-266`)<br>`compiler/src/verify/decl_check/call_sig.ts` (`:990-1098`)<br>`compiler/src/verify/decl_check/synth.ts` (`:956-990`)<br>`compiler/src/verify/decl_check/check.ts` (`:280-283`, `:1457-1463`, `:1620-1635`, `:2185-2300`)<br>`compiler/src/verify/borrow_cfg/build.ts` (`:236-245`, `:1307-1310`)<br>`compiler/src/verify/arena/arena_ownership.ts` (`:55-94`)<br>`compiler/src/verify/ownership_checker.ts`（详表见 §0.1.1） | 1. **`elemFrozen` + `as_mut_slice` + `AF1`**：统一用令牌正交后缀 `!ef`（顺序 `base[!ro][!ef]`）复用现有 `origin`/`lockSrc` 与 `FlowImpl`，零平行表；`rootPath(e)` 穿透内建 `recv.as_mut_slice()` 并审齐全部 24 处调用点；`err(...)` 支持自定义 `fixRecipe` 承接 `AF1`；<br>2. **`SlotBuf` 下标 + `D338` 后半**：`call_sig.ts` 新增 `indexElemOf`（支持 `SlotBuf`，不污染 `elemOf` 以保活 `for x in sb` 报 `E0345`），`synth.ts:989` 与 `lvalueType:1052` 改调 `indexElemOf`；`check.ts` 新增统一入口 `checkWritableIndexChain` 拦截只读下标（无 `index_mut_place`/`@operator("[]=")`）用于 `mut` 实参、`mut self` 接收者、非末尾左值字段赋值 `x[i].f = v`、复合赋值 `x[i] += v`、`mut dyn`、`mut` 捕获与管道 `mut` 位；<br>3. **`D341`**：`member_access.ts` 对 `TypeSlice`/`TypeArray`/`TypeTuple`/`TypeNullable` 与 `BUILTIN_HOSTS` 统一接入单一入口 `pickProvider`（立刻打通 `[]T`/`[N]T` 扩展 Trait 与 `BUILTIN_HOSTS` 未覆写默认方法 `P4b`）；`decl_index.ts:250` 修正非 `TypeName` 目标的辅助 `owner` 键；`borrow_cfg/build.ts:236` `typeNameOf` 补 `TypeSlice -> "[]T"` / `TypeArray -> "[N]T"`（对齐 `borrow_cfg/types.ts:1063` `receiverKey`）；`check.ts:280` 顺手将模块限定泛型函数作值接入 `noteGenericFnValue`。 | ✅ 改 `decl_check/`、`borrow_cfg/build.ts`、`arena_ownership.ts`、`ownership_checker.ts` |
| **4. 代码生成与参考执行（`gen` / `jrt`）** | `compiler/src/backend/js/gen.ts` (`:373-379`, `:3011`, `:4836-4886`, `:5202-5258`, `:6124`, `:6493`)<br>`compiler/runtime/jrt.ts` (`:363-377`, `:4245-4329`, `:5801-5963`, `:6982-7036`, `:7127-7227`, `:7828-7865`, `:8003-8078`, `:8228-8314`, `:8480-8525`) | 1. **`D336` + `swap`**：`Rec` 懒缓存 `elemCells?: Cell[]`，每个代理 `Cell` 持 `arrayBacking: { rec, key, hostCell, hostPath }`，实现 `[N]T` 切片与原数组 `Rec.f[k]` 双向共享、`lwrite` 实时写回、GC `withTransientCompositeRoot` 精确描述、且 `copy(rec)` 不复制 `elemCells`；`a[lo..hi]`（`:6982`）统一委托 `subSlice(demote(place))` 消除重复构造；`Vec`/`Slice`/`Array.swap` 均交换既有 `Cell.value` + `gen++`（不替换 `Cell` 对象引用），`Slice.swap` 遇 `arenaSliceMut` 对 `i`/`j` 两端调 `arenaSliceElemWriteCheck`；<br>2. **`SlotBuf`**：`jrt.ts` 新增 `builtinCapForPrecond` 与 `index_lt_cap` 前置校验；实现 `slotSet`（含 `withTransientCompositeRoot` 保活替换旧满槽 GC 载荷）、`slotSwapSlots`、`slotClear`（先摘槽再逆序/逐槽析构防重入与 GC 漏根）；`elemLoc` 与 `uindexAt` 支持 `slotbuf` 已占用槽（越界或空槽分别抛 `INDEX_OUT_OF_BOUNDS` / `UNCHECKED_OOB`）；`gen.ts` `:3011`/`:6124`/`:6493` 左值下标类型同步支持 `SlotBuf`；<br>3. **`D341`**：`gen.ts:373` `implOwner` 补 `TypeArray -> "arr"`，`:5218` `emitGenericMethodCall` 补 `TypeSlice -> "[]"` / `TypeArray -> "arr"`，`jrt.ts:7203` `recvNode` 对定长数组 `Rec` 补 `head: "arr", arrLen`；`gen.ts:4836` `staticPath` 补模块限定函数值 `mod.fn` 发射（含泛型 `genericFnLead` 包装）。 | ✅ 改 `gen.ts`、`jrt.ts` |
| **5. 形式化预言机与既有守卫** | `formal/`、`compiler/tools/formal_diff.ts`<br>`compiler/tests/builtins/run_tests.ts` (`:1017`)<br>`compiler/tests/runtime/jrt_tests.ts` (`:2446-2560`)<br>`compiler/tests/spec_corpus/E0339/E0339-N164.jn` & `E0339-N165.jn` | 1. `formal/` 与 `formal_diff.ts` 经检索零引用 `SlotBuf` / `as_mut_slice` / `swap`；<br>2. `jrt_tests.ts:2446`（G-37 守卫）须同步登记 `Vec.swap`、`Slice.swap`、`Array.swap`、`SlotBuf.set`、`SlotBuf.swap_slots` 5 键；<br>3. `builtins/run_tests.ts:1017` 断言 `SlotBuf` 无 `index_place` 及 `E0339-N164.jn`/`E0339-N165.jn` 须随 `P-37`（`P37-Q8 = A`）同步更新（详见 §0.6 确认项 #3）。 | ✅ 同步更新上述守卫与语料，补齐新增回归 |

---

#### 0.1.1 `ownership_checker.ts` `elemFrozen` 与 `as_mut_slice` 实时行号与改动落点表

基线提交 `34bdd520` 实测精确定位（全部在单一文件 `compiler/src/verify/ownership_checker.ts` 及配套 `compiler/src/verify/arena/arena_ownership.ts`）：

| 符号 / 位置（`文件:行号`） | 现行实现（基线 `34bdd520`） | 本单改动点 |
| :--- | :--- | :--- |
| `FlowImpl` (`ownership_checker.ts:327-337`) | 含 `ret`/`dests` 与 `retRo`/`destsRo` | 增可选 `retEf?: Set<string>` / `destsEf?: Map<string, Set<string>>`（不改 `ret`/`dests` 根形字符串，100% 兼容 `T54` 与 `.jnsum` v1） |
| `err` (`ownership_checker.ts:448-450`) | `err(code, span, message)` 固定取 `FIX[code]` | 增可选 `fixRecipe?: string` 参数（默认 `FIX[code]`），供 `AF1` 定向输出 `as_mut_slice()` 建议 |
| `erasedOrigin` (`ownership_checker.ts:748-772`) | `this.isPlaceExpr(e)` 调 `placeRootsOrTemp(e)`；复合值擦除调 `this.stripRo(t)` | ① `placeRoots` 穿透单点切片下标并标 `!ef` 后，`val d: dyn Peek = r[0]` / `val d: dyn Peek = outer.as_slice()[0]` 自动吸入 `Origin(sliceExpr)!ef`（零特判）；② 复合值擦除剥 `!ro` 时**保留 `!ef`**（`stripRoKeepEf`） |
| `rootPath` (`ownership_checker.ts:851-873`) | 只剥 `field`/`index`/`unwrap`/`deref` | 新增 `isBuiltinAsMutSliceCall(cur)` 分支：命中内建 `(Vec \| [N]T).as_mut_slice()`（排除用户遮蔽 `Vec`）时令 `indexed = true; cur = cur.callee.target` 继续回溯；并核清全部 24 处调用点（见下表） |
| `checkBind` (`ownership_checker.ts:1697-1850`) | ① `:1762` `lockSrc` 调 `hostLockTokens(st.host)` 不区分 `for` 元素；② `:1825` 用 `stripRo(t) === "temp"` | ① `for` 元素绑定（`firstSel === "elem"`）传 `hostLockTokens(st.host, true)` 给全部源根打 `!ef`；② `:1825-1826` 改用 `stripTokFlags(t) === "temp"` |
| `checkAssign` (`ownership_checker.ts:1973-1976`) | `:1975` `frozenPlace(st.base, st.fields, st.span, "赋值", st.indexed)` | 传递 `isWholeRebind = st.fields.length === 0 && !st.indexed && st.deref !== true`：整绑定重绑 `s = other_slice` 不触发切片侧 `elemFrozen`；其余 `s[i] = rhs`、`s[i] += rhs`、`s[i].f = rhs` 均触发 `elemFrozenHit` 报 `E0202` |
| `absorbDest` / `checkRetView` / `recordFlowImplEdge` (`:2227`, `:2455`, `:2467-2490`) | 只读写 `!ro`（`retRo`/`destsRo`）与 `stripRo` | 同步用 `parseTokFlags(rawTok)` 读取 `ro` 与 `ef`，写入 `retEf`/`destsEf`；临时/未知比对改用 `stripTokFlags` |
| `consumeInitBody` / `evalProducedValue` / `checkReturnConsume` (`:2288-2290`, `:2324-2333`, `:2397-2430`) | 仅 `isRangeIndex` 绕过 `copyPlace`；仅 `rootPath !== null` 调 `copyPlace` | ① 对 `isBuiltinAsMutSliceCall` 走 `checkExpr`（确保 `var s = v.as_mut_slice()` 完整检查 `mut self` 可写与冻结，不误进 `copyPlace`）；② 对 `rootPath === null` 但穿透单点切片下标（`singleSliceIndexBase(e) !== null`，如 `outer.as_slice()[0]`）的位置，若元素为 `UniqueMove` 同样按 `copyPlace` 报 `E0211`（堵死 `r01c` 绕过） |
| `originOfCore` (`ownership_checker.ts:2540-2648`) | `:2542` `host === true` 走 `rootPath`；`:2606-2647` `case "index"` 直接 `originOf(e.target, out)` | ① `:2542` `host === true` 时排除 `isBuiltinAsMutSliceCall(e)` 与单点切片下标（或对单点下标施加 `markElemFrozen`）；② `case "index"` 命中单点切片/容器下标（`!isRangeIndex && indexOpCall === null`）且目标为 `slice`（或 `[N]T`/`Vec`/`SlotBuf`）时，结果令牌统一施加 `markElemFrozen` |
| `placeRoots` (`ownership_checker.ts:2787-2812`) | 遇 `index` 仅 `path.length = 0; cur = cur.target`，丢弃 `Origin(sliceExpr)` 且在内联 `outer.as_slice()[0]` 上退化为 `["temp"]` | **核心单定义处**：沿路径回溯时：① 命中单点切片下标 `isSingleSliceIndex(cur)` 时，求 `originOf(cur.target, sliceOrg)`，将全部令牌经 `markElemFrozen` 直接返回（不混入切片描述符 `local:r` 亦不退化为 `["temp"]`；若 `sliceOrg` 为空则 fail-closed 兜底）；② 命中单点拥有容器下标（`Vec`/`array`/`SlotBuf`）时记 `sawElemIndex = true`，回溯到宿主根后对产出的根令牌施加 `markElemFrozen` |
| `parseTokFlags` / `stripTokFlags` / `markRo` / `markElemFrozen` / `tokInfo` / `tokRootForm` (`:2819-2892`) | 仅处理末尾 `!ro` | 统一规范化后缀 `base[!ro][!ef]`：`parseTokFlags` 一次解析 `{ raw, ro, ef }`；`markRo` 保持 `!ro` 在 `!ef` 前不丢 `!ef`；`markElemFrozen` 对 `local:`/`place:`/`in:`/`bind:`/`arena_tok:`/`arena_mslice:` 附着 `!ef`；`tokInfo` 增 `elemFrozen: boolean`；同步更新 `arena_ownership.ts` 4 处助手（`stampArenaGuardOrigin`、`parseArenaGuardBind`、`isArenaTokOrigin`、`isArenaMutSliceOrigin`）兼容 `!ef` |
| `hostLockTokens` (`ownership_checker.ts:2904-2915`) | 过滤 `t !== "temp"`，不标 `!ef` | 增可选 `elemFrozen = false` 参数（`for` 元素传 `true`），使用 `stripTokFlags(t) !== "temp"`；因 `placeRoots` 已穿透单点切片下标并返回 `Origin(sliceExpr)!ef`，`if r[0] is Hold(v)`、`if outer.as_slice()[0] is Hold(v)`、`if r[0] is some(p)` 自动拿到带 `!ef` 的源根令牌，永不退化为空集 `{}` |
| `frozenHit` / `elemFrozenHit` / `frozenPlace` (`ownership_checker.ts:2921-2969`) | ① `frozenHit:2929` `bind:` 在 `indexed === true` 跳过；② `frozenHit:2934` 跳过 `inf.kind === "in"`；③ `frozenPlace` 不查切片 `b.origin` 源根的活跃 `!ef` | ① `frozenHit`：当令牌带 `!ef` 时，允许 `inf.kind === "in"` 匹配形参 `b`（覆盖 `r01b`/`r02` 的 `xs[0] = ...`），允许 `parseArenaGuardBind(t)` 在 `indexed === true` 匹配 `m`（覆盖 `r04` 的 `m[0] = ...`）；<br>② 新增单一函数 `elemFrozenHit(srcTokens, exclude)`：扫描栈上所有存活绑定的 `origin`/`lockSrc` 中带 `!ef` 的令牌，若与 `srcTokens` 任一令牌指向同一绑定且字段路径互为前缀（或同一 `arena_tok`/`arena_mslice`/`bind` 身份），返回冻结绑定名；<br>③ `frozenPlace(..., isWholeRebind = false)`：当 `!isWholeRebind` 且 `isMutableViewTy(b.ty)` 时调用 `elemFrozenHit(b.origin, b)`，命中即报 `E0202_VIEW_INVALIDATION` |
| `callApply` (`ownership_checker.ts:3550-3569`) | 消费 `FlowImpl.retRo`/`destsRo` | 同步消费 `impl.retEf` / `impl.destsEf` 对命中边施加 `markElemFrozen` |
| `checkOriginWritable` (`ownership_checker.ts:3851-3916`) | `:3859`/`:3863` 用 `t.endsWith("!ro")`；`:3865` 用 `b.origin.has(...)` | 改用 `parseTokFlags(t).ro` 与剥离标志后的集合比对，防止 `!ro!ef` 漏判只读 |
| `placeWriteError` (`ownership_checker.ts:3960-4039`) | `mut_use` 路径剥离循环不识别 `as_mut_slice()` | 在 `mut_use` 循环中对 `isBuiltinAsMutSliceCall(cur)` 置 `idxSeen = true; cur = cur.callee.target` 继续向上校验宿主可写性 |
| `checkArg` (`ownership_checker.ts:4227-4235`) | `mut` 实参 `checkPlaceWritable` 固定默认 `FIX[E0106]` | 当 `eff.expr` 命中内建 `(Vec \| [N]T).as_slice()` 报 `E0106` 时，传入 `AF1` 专属 `fixRecipe`（提示改写 `f(mut v.as_mut_slice())`）；随后 `reserveConflict` / `checkFrozen` 自动经 `rootPath` + `elemFrozenHit` 生效 |
| `checkReceiver` & `checkCallModes` (`:4591-4610`, `:4707-4750`) | ① `mut self` 报 `E0106` 固定默认 `FIX`；② 只读接收者 `v.as_mut_slice().len()` 若因 `rootPath !== null` 跳过 `checkExpr(target)` 会漏查 `as_mut_slice` 自身 `mut self` | ① `mut self` 遇内建 `as_slice()` 报 `E0106` 时附 `AF1` `fixRecipe`；② `checkReceiver(..., null)` 对 `isBuiltinAsMutSliceCall(expr)` 补查 `checkPlaceWritable` + `reserveConflict("mut")` + `checkFrozen`（保证 `val v; v.as_mut_slice().len()` 照报 `E0106`）；③ `ownPlace:3734` 对 `isBuiltinAsMutSliceCall(cur)` 转 `checkExpr` 防误报 `E0214` |
| `checkExpr` `closure` `mut` 捕获 (`ownership_checker.ts:4992-4996`) | 仅调 `checkPlaceWritable`，漏调 `checkFrozen` | 补加 `this.checkFrozen(ident, c.span, "mut 捕获")`（同时拦宿主冻结与切片 `elemFrozen` 捕获，与 `checkArg`/`checkReceiver`/`mut dyn` 齐平） |

---

#### 0.1.2 `elemFrozen` × 归档探针与 `D233` 全量纸面逐格核验表（交接单 §0.1 第 1 项必核）

| 探针 / 语料 | 关键代码构造 | `elemFrozen` 令牌与判定路径推演 | 预期 `check` | 预期 `run` | 与要求对比 |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **`p1a`** | `var a: [2]i64 = [1,2]; var s = a.as_slice(); write_slice(mut s)` | 无单点下标派生绑定，无 `!ef`；`D336` `arrayBacking` 回写 `a.f["0"] = 42` | 0 诊断 | `pass` | ✅ 关闭 `D336` |
| **`p1d`** | `var a: [2]i64 = [1,2]; write_slice(mut a[0..2])` | 区间切片不打 `!ef`；`a[0..2]` 走 `subSlice(demote)` 回写 `a` | 0 诊断 | `pass` | ✅ 关闭 `D336` |
| **`p1e`** | `write_slice(mut v.as_slice())` | `as_slice` 非 `as_mut_slice`，`placeWriteError` 报 `E0106` + **`AF1` 定向 `fixRecipe`** | `E0106` (+`AF1`) | — | ✅ 保活 `P37-Q1 = 1A` + `AF1` |
| **`p1g`** | `val r = outer.as_slice(); val elem_view = r[0].as_slice(); var s = outer.as_slice(); replace_elem(mut s)` | `elem_view.origin = {local:outer!ef}`；`s.origin = {local:outer}`；`checkArg` → `checkFrozen(s)` → `elemFrozenHit` 命中 `elem_view` | **`E0202`** | — | ✅ 根治 `D335` (`local` 根) |
| **`p1h`** | `write_slice(mut v[0..v.len()])` | 区间切片无 `!ef` | 0 诊断 | `pass` | ✅ 保持通过 |
| **`p1i`** | `val elem_view = outer[0].as_slice(); replace_elem(mut outer[0..1])` | `elem_view.origin = {local:outer!ef}`；`checkFrozen(outer[0..1])` 命中 `elem_view` | **`E0202`** | — | ✅ 保持拒绝 |
| **`p1k`** | `fn(mut xs: []Vec<i64>) { val elem_view = xs[0].as_slice(); var b = xs; b[0] = own empty }` | `elem_view.origin = {in:xs@0!ef}`；`b.origin = {in:xs@0}`；`checkAssign` → `frozenPlace("b", ..., indexed=true)` → `elemFrozenHit` 命中 `elem_view` | **`E0202`** | — | ✅ 根治 `D335` (`in:xs` 根) |
| **`r01a`** | `val r = outer.as_slice(); if r[0] is Boxed.Hold(v) { var s = outer.as_slice(); wipe_boxed(mut s) }` | `v.lockSrc = {local:outer!ef}`；`checkFrozen(s)` → `elemFrozenHit` 命中 `v` | **`E0202`** | — | ✅ 根治 `D337` |
| **`r01b`** | ① `val r = xs; if r[0] is Hold(v) { xs[0] = Empty }`<br>② `if outer.as_slice()[0] is Hold(v) { outer[0] = Empty }` | ① `v.lockSrc = {in:xs@0!ef}` → `frozenHit(xs)` 认带 `!ef` 的 `in:` 报 `E0202`；<br>② `placeRoots(outer.as_slice()[0]) = [local:outer!ef]`（不退化 `"temp"`）→ `v.lockSrc = {local:outer!ef}` → `frozenHit(outer)` 报 `E0202` | **`E0202` ×2** | — | ✅ 根治 `D337` |
| **`r01c`** | ① `if r[0] is some(p) { var s = outer.as_slice(); wipe_ptr(mut s) }`<br>② `val item: Vec<i64> = outer.as_slice()[0]; outer.clear()` | ① `p.lockSrc = {local:outer!ef}` → `elemFrozenHit(s)` 报 `E0202`；<br>② `consumeInitBody` 对 `singleSliceIndexBase` 走 `copyPlace` 报 `E0211`（与 `val item = r[0]`/`outer[0]` 同口径；见确认项 #1） | **`E0202` + `E0211`** | — | ✅ 根治 `D337` |
| **`r02`** | ① `val d: dyn Peek = r[0]; var s = outer.as_slice(); wipe_hold(mut s)`<br>② `val r = xs; val d: dyn Peek = r[0]; xs[0] = ...` | ① `d.origin = {local:outer!ef}` → `elemFrozenHit(s)` 报 `E0202`；<br>② `d.origin = {in:xs@0!ef}` → `frozenHit(xs)` 报 `E0202` | **`E0202` ×2** | — | ✅ 根治 `D337` |
| **`r03`** | ① `val f = fn[ev = r[0].as_slice()]()...; replace_elem(mut s)`<br>② `val h = Holder{s: outer.as_slice()}; val ev = h.s[0].as_slice(); replace_elem(mut s)`<br>③ `val t = (outer.as_slice(), 1); val ev = t.p0[0].as_slice(); replace_elem(mut s)` | ① `f.origin = {local:outer!ef}`；② `ev.origin = {local:outer!ro!ef}`；③ `ev.origin = {local:outer!ro!ef}`；三处 `checkFrozen(s)` → `elemFrozenHit` 全部命中 | **`E0202` ×3** | — | ✅ 根治 `D337` |
| **`r04`** | ① `var g: borrow(mut) OuterWrap = h.get_mut()?; val r = g.v.as_slice(); val ev = r[0].as_slice(); var s = g.v.as_slice(); replace_elem(mut s)`<br>② `var m = ms.get_mut()?; val r = m; val d: dyn Peek = r[0]; m[0] = ...` | ① `ev.origin = {local:g:v!ef}`、`s.origin = {local:g:v}` → `elemFrozenHit` 报 `E0202`；<br>② `d.origin = {arena_tok:...\|!ef, arena_mslice:...\|!ef, bind:m@seq!ef}` → `frozenHit(m, indexed=true)` 认带 `!ef` 的 `bind:`（及 `elemFrozenHit`）报 `E0202` | **`E0202` ×2** | — | ✅ 根治 `D337` |
| **`r05`** | `var s = v[0..2]; val before = v[0]; s[0] = 99; val after = v[0]` | `before` 为 `i64`（非视图、非借用锁），栈上无任何 `!ef` 令牌 | **0 诊断** | `pass` | ✅ 零误拒 |
| **`E0106-P3`** | `var s = v.as_slice(); if true { val d: mut dyn Tm = s; d.shrink() }; return s.len()` | `v.as_slice()` 不打 `!ro`，无单点下标 `!ef`，块出口 `d` 弹栈 | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`E0106-P8`** | `write_direct`/`write_via_copy`/`write_via_subslice`/`pass_mut_copy` | 全部顶层切片转手与区间子切片 `xs[1..3]`，零 `!ef` 令牌 | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`E0106-P9`** | `var Vec`/`var [N]T`/`own Vec`/`new stack`/`borrow(mut)` 派生 `as_slice` 后写入 | 全部顶层切片写入，无 `!ef` 令牌（且 `var [N]T` 现同步回写原数组） | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`E0106-P10`** | 闭包 `mut w` / `w` 捕获 `v.as_slice()` 写入；整绑定重绑 `l = b` | 无 `!ef` 令牌；`l = b` 标 `isWholeRebind = true` | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`E0106-P12`/`P13`** | 闭包同名形参遮蔽 `mut xs` 后经 `l` 写入 | `l.origin = {in:xs@0}` 无 `!ef`，身份序 `@seq` 不变 | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`D233 H03`** | `fn(mut xs: []i64) { var a = xs; var b = a; b[0] = 9; var c = b[1..3]; c[1] = 40 }` | 全程无单点下标派生视图/借用，零 `!ef` 令牌 | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`D233 H09/H12/H13/H21`** | 顶层切片转手、闭包遮蔽、跨模块 `id(v.as_slice())` 与 `lib.fill(mut s)` | `FlowImpl` `retEf` 为空，无 `!ef` 令牌 | **0 诊断** | `pass` | ✅ 100% 保活 |
| **`D233 H01/H02/H04/H05/H07/H08/H10/H11/H14～H20`** | 只读源 / 复合值 `!ro` / `own` 裸视图形参 / 窄化锁 | 原有 `E0106` / `E0202` / `E0203` 路径完全不变 | 保持原拒绝 | — | ✅ 0 回归 |
| **`D233 H06`** | `impl Te for []i64 { fn eat(own self) { self[0] = 9 } }; xs.eat()` | `D341` 打通 `[]T` 扩展 Trait 后不再误报 `E0339`，精准保留 `E0106` + `E0211` | `E0106`+`E0211` | — | ✅ 列入 `impact-predict` `expected_other_change` |

---

#### 0.1.3 `SlotBuf`、`D338` 后半、`D336` 与 `D341` 全链路触点核对表（交接单 §0.2 必核）

| 模块 / 缺陷 | 完整触点（`文件:行号`） | 类型键 / 唯一分派口径 | 零双套分派确认 |
| :--- | :--- | :--- | :--- |
| **`SlotBuf` 读写下标 + 新原语（`BG3`）** | `library/builtin/slots.jni` (`:16-60`)<br>`sema/builtin_sync.ts` (`:770-835`)<br>`decl_check/call_sig.ts` (`:1052`, `:1085-1098`)<br>`decl_check/synth.ts` (`:977-990`)<br>`backend/js/gen.ts` (`:3011`, `:6124`, `:6493`)<br>`runtime/jrt.ts` (`:828-926`, `:5922-5963`, `:7127-7165`, `:7828-7865`, `:8003-8078`, `:8228-8251`) | 1. 新增 `indexElemOf` 专用于下标元素类型（含 `SlotBuf`），`elemOf` 专用于迭代源（不含 `SlotBuf`，保活 `E0345-N42/N44`）；<br>2. `jrt` 前置条件拆分 `selfLen` 与 `selfCap`（`index_lt_cap` 仅限 `SlotBuf`）；<br>3. `elemLoc` / `uindexAt` 直接返回已占用槽 `Cell` 的 `Loc`（空槽或越界分别抛 `INDEX_OUT_OF_BOUNDS` / `UNCHECKED_OOB`），复现与 `Vec` 相同的 `lread`/`lwrite`/`subLoc` 通道。 | ✅ 无第二套 `SlotBuf` 读写路径 |
| **`D338` 后半（只读下标 `mut` 拦截）** | `decl_check/check.ts` (`:1457-1463` `CallExpr` `mut` 实参/管道 `mut`/接收者, `:1620-1635` `mut` 捕获, `:2205-2270` `AssignStmt` 非末尾下标与复合赋值, `mut dyn` 擦除位) | 单一函数 `checkWritableIndexChain(dc, target, env, span, what)` 沿前缀链检查每个非区间单点下标段：若宿主剥 `heap`/`borrow`/`gc` 后为具体 `TypeName`（非 `arena`、`Self`、`<opaque>`），统一查 `opCallOf(dc, ct, "[]=", 3, span)` 与 `lookupBuiltinOp(tn, "index_mut_place")`；缺失一律报 `E0339`。 | ✅ 6 类写消费点共用一处函数 |
| **`D336` `[N]T` 切片共享回写 + `swap`** | `runtime/jrt.ts` (`:363-377` `Rec`, `:4299-4329` `lwrite`, `:5801-5820` `demote`, `:6982-7004` `index` range, `:8252-8314` `Vec`, `:8480-8525` `Slice`/`Array`) | `Rec` 懒持 `elemCells?: Cell[]`，代理 `Cell` 持 `arrayBacking: { rec, key, hostCell, hostPath }`（`owned = false`，元素所有权与析构仍唯一归宿主 `Rec.f[k]`）；`a[lo..hi]` 委托 `subSlice(demote(place))` 消除两套 `View` 构造；`copy(rec)` 不复制 `elemCells`。 | ✅ `as_slice`/`as_mut_slice`/`a[lo..hi]` 单一共享路径 |
| **`D341` `[]T`/`[N]T` 扩展分派 + `P4b` + `mod.fn`** | `decl_check/decl_index.ts` (`:250`, `:421`)<br>`decl_check/member_access.ts` (`:79`, `:170-201`, `:250-266`)<br>`decl_check/check.ts` (`:280-283`)<br>`borrow_cfg/build.ts` (`:236-245`)<br>`backend/js/gen.ts` (`:373-379`, `:4836-4886`, `:5214-5220`)<br>`runtime/jrt.ts` (`:7203-7211`) | 1. 静态检查：`member_access.ts` 对 `TypeSlice`/`TypeArray`/`BUILTIN_HOSTS` 统一走 `pickProvider`（与 `call_sig.ts:488` 同源）；`borrow_cfg/build.ts:236` `typeNameOf` 补 `"[]T"` / `"[N]T"`（与 `borrow_cfg/types.ts:1063` `receiverKey` 同源）；<br>2. 后端与运行期：统一头名 `TypeSlice -> "[]"`、`TypeArray -> "arr"`（对齐 `jrt.ts:7294/7305` `matchRPat`），覆盖 `gen.ts` `implOwner`、`emitGenericMethodCall` 与 `jrt.ts` `recvNode`；<br>3. `mod.fn` 值发射：`gen.ts:4836` `staticPath` 按 `e.declKey` / `importAliases` 查 `this.fns` 并复用 `IdentExpr:4108-4116` 的非泛型直发与泛型 `genericFnLead` 包装（`check.ts:280` 同步支持泛型 `mod.fn` 写 `noteGenericFnValue`）。 | ✅ 零双套分派，前中后端键 1:1 对齐 |

---

#### 0.1.4 全仓碰撞与检索留痕

1. **新增方法名与存量 `E0339` / `E0106` / `E0202` 碰撞扫描**：
   - 检索目录：`compiler/tests/spec_corpus/{E0339,E0106,E0202}/`
   - 正则：`\.(swap|as_mut_slice|swap_slots)\b`
   - 实测结果：**0 碰撞**。
2. **存量 `SlotBuf` / 切片与数组 `impl` / `mut x[i]` 扫描**：
   - 检索目录：`compiler/tests/spec_corpus/`、`compiler/tests/builtins/`、`compiler/tests/runtime/`、`docs/tests/`、`formal/`
   - 正则：`SlotBuf`、`impl.*for\s+(\[\]|\[.*\])`、`mut\s+[A-Za-z_]\w*\[[^.\]]+\]`、`@operator\("\[\]"\)`
   - 实测结果：
     - `compiler/tests/spec_corpus/`：检出 `E0339/E0339-N164.jn` 与 `E0339/E0339-N165.jn`（原 P-31 #19 `SlotBuf` 无下标反例，见确认项 #3）；其余活跃语料 0 碰撞；
     - `compiler/tests/builtins/run_tests.ts:1017`：断言 `lookupBuiltinOp("SlotBuf", "index_place") === undefined`，随 `P-37` 同步更新；
     - `docs/tests/` 归档探针：检出 17 个将在 `impact_scan` 中按预期变化的归档探针（全量列入 §0.7 `impact-predict`）；
     - `formal/` 与 `compiler/tools/formal_diff.ts`：0 命中。
3. **`!ro` 与 Arena 令牌助手全仓清点**：
   - 检索目录：`compiler/src/verify/`
   - 正则：`!ro|stripRo|markRo|retRo|destsRo|parseArenaGuardBind|isArenaTokOrigin|isArenaMutSliceOrigin`
   - 实测结果：仅命中 `ownership_checker.ts` 与 `arena/arena_ownership.ts` 共 35 处，全部纳入 §0.1.1 改造范围，无散落副本。

---

### 0.2 改什么 / 不改什么

#### 改什么

1. **内建真值源、前置条件管线与规范卷同批收官**：
   - `compiler/src/frontend/rd_parser.ts:1831`、`compiler/src/sema/builtin_sync.ts`、`compiler/src/sema/builtin_index.ts`、`compiler/src/sema/builtins.ts`：开放 `@builtin(builtin_op, op = "slice_range")` 在 `ref_ctor` 宿主上使用 `ret_view = "none"`；扩展 `builtinPreconditionEntries` 识别 `swap` 双下标（`< self.len()` / `Array` `< N`）与 `SlotBuf` `< self.cap()`（`index_lt_cap`）；
   - `library/builtin/{vec,scalars,slots,arena}.jni`：补齐 `Vec`/`Slice`/`Array.swap`、`Vec`/`Array.as_mut_slice`、`SlotBuf.{set, swap_slots, clear, index_place, index_mut_place}` 与 `ArenaStr`/`ArenaSlice`/`ArenaMutSlice` `slice_range`；跑 `builtin-sync` 与 `attr-sync`；
   - 规范卷同批更新：`core/01 §2`、`core/02 §3.5/§4.3`、`core/03 §3.2/§3.3`、`surface/03 §2–§3`、`next/09:29`；
   - 提案与台账收口：`P-37` 卷首状态与 `proposal/README.md` 改为“实施完成，待独立验收”；`BG1`、`BG3`、`BG6`、`D335`～`D338`、`D341` 更新为“已修，待验收线关闭”并追加轨迹（`BI1` 轨迹追加 `D341` 已打通；`AF1` 保持“观察中”并追加已挂 `fixRecipe` 轨迹）。
2. **`ownership_checker.ts` + `arena_ownership.ts`**：
   - 落地 `!ef`（`elemFrozen`）令牌编码、四载体穿透（`originOf`/`placeRoots`/`hostLockTokens`/`erasedOrigin`/`for`）与跨函数 `FlowImpl.retEf`/`destsEf` 传播、切片侧与宿主侧双向拦截（`frozenHit`/`elemFrozenHit`/`frozenPlace`，覆盖 `s[i] = rhs`、`s[i] += rhs`、`s[i].field = rhs`、`s[i].mut_method()`、`s.swap(...)`、`f(mut s)`、`f(mut s[i])`、`mut dyn`、`mut` 闭包捕获及宿主写/清空/出借/`own`/`drop`）；
   - `rootPath` 与 `placeWriteError` 穿透内建 `(Vec | [N]T).as_mut_slice()` 并审齐全部 24 处调用点；
   - `err(...)` 增可选 `fixRecipe`，为 `f(mut v.as_slice())` / `v.as_slice().swap(...)` 误写输出 `AF1` 精确修复建议。
3. **`decl_check` + `borrow_cfg/build.ts`**：
   - `SlotBuf` 下标元素定型（`indexElemOf`，不破坏 `for x in sb` `E0345`）；
   - `check.ts` 落地 `checkWritableIndexChain` 根治 `D338` 后半（只读下标用于 `mut` 实参、`mut self` 接收者、非末尾左值字段赋值、复合赋值、`mut dyn`、`mut` 捕获与管道 `mut` 位报 `E0339`）；
   - `decl_index.ts`、`member_access.ts`、`borrow_cfg/build.ts` 落地 `D341` 前端（`[]T`/`[N]T` 扩展 Trait 分派与 `BUILTIN_HOSTS` 未覆写默认方法查找 `P4b`）。
4. **`gen.ts` + `jrt.ts`**：
   - `[N]T` 切片双向共享 `Cell` 回写（`D336`）与 `Vec`/`Slice`/`Array.swap`（保 `Cell` 身份 + `gen++` + `ArenaMutSlice` `arenaSliceElemWriteCheck`）；
   - `SlotBuf` `set`（含 `withTransientCompositeRoot` GC 保活）、`swap_slots`、`clear`、已占用槽 `elemLoc`/`uindexAt`（空槽与越界抛 `INDEX_OUT_OF_BOUNDS` / `UNCHECKED_OOB`）与 `gen.ts` 左值类型下钻；
   - `D341` 后端：`[]T`/`[N]T` 扩展 Trait 静态直发与运行期 `recvNode` 分派，以及 `staticPath` 模块限定函数值 `mod.fn` 发射。
5. **连带修复项（满足 SOP §4.3 全部 4 项门槛：同触点、规范明文、小改动、边界可控）**：
   - **连带项 1（`decl_check/check.ts:280` `leafCompat`）**：对模块限定泛型函数作值（`e.kind === "FieldExpr"` 且 `modFnOf(dc, e)` 命中泛型自由函数，如 `apply(x, mod.id)`）补调 `noteGenericFnValue`（约 5 行，依据 `next/01 §3.4`），使 `D341` 的 `mod.fn` 值发射同时支持泛型与非泛型模块函数；
   - **连带项 2（`ownership_checker.ts:4995` `closure` `mut` 捕获）**：在 `c.mode === "mut"` 捕获处补加 `this.checkFrozen(ident, c.span, "mut 捕获")`（约 2 行，依据 `core/02 §4.6` & `core/03 §3.2`），消除 `mut` 捕获相对 `mut` 实参/`mut self`/`mut dyn` 的冻结与 `elemFrozen` 漏洞。
6. **语料、单测与清单全量固化**：
   - 固化基线探针 `p1a`/`p1d`/`p1e`/`p1g`/`p1h`/`p1i`/`p1k`/`p2`/`p4` 与红队探针 `r01a`～`r05`/`r07`、`p36/r03`/`r04`/`r10`、`P4b`、`mod.fn`（含泛型）作值、复合写拦截（`s[i] += rhs`/`s[i].field = rhs`/`s[i].mut_method()`）、`SlotBuf<gc Node>.set` `--gc-audit=stress` 零漏根、`HashMap.modify` 异常安全原型；
   - 同步更新 `E0339-N164.jn`/`N165.jn`、`builtins/run_tests.ts:1017`、`jrt_tests.ts` G-37 守卫与 `regression_catalog.md`。

#### 不改什么

- 不给 `Vec`/`[N]T.as_slice(self)` 加 `!ro`（严守用户 `P37-Q1 = 1A` 裁定，100% 保活 `E0106-P3/P8/P9/P10/P12/P13`）；
- 不编写 `library/std/` 业务模块实现（留后续 `std_factory` 批次）；
- 不修改全局 `docs/tests/fuzz_seeds.json`（仅向本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 追加分配未用种子）；
- 不修改 `docs/tests/` 下已归档的历史探针文件本身（如 `2026-11-17_p31_builtin_probes/`、`2026-12-02_p37_builtin_probes/` 等，只读存档）。

---

### 0.3 必做失败关闭防线清单（Fail-Closed Checklist）

按 AST 消费点与运行期边界系统清点（实施完毕后在 G4 日志逐号回填 `文件:行号`）：

| 编号 | AST 消费点 / 运行期入口 | 防线要求（未满足/未识别时必须拒绝，严禁静默放行） |
| :---: | :--- | :--- |
| **FC-1** | `rd_parser.ts:1831` & `builtin_sync.ts:1794` `slice_range` `ret_view = "none"` | 仅允许 `op === "slice_range"` 且宿主为 `ref_ctor`（`ArenaStr`/`ArenaSlice`/`ArenaMutSlice`）时使用 `ret_view = "none"`；其他 `op`、`builtin_fn`、`method_meta` 或非 `ref_ctor` 宿主标 `"none"` 一律解析/同步报错。 |
| **FC-2** | `builtin_sync.ts:753` & `jrt.ts:828` 前置条件管线（`swap` & `SlotBuf`） | `index_lt_cap` 仅对 `SlotBuf` 宿主识别，`< N` 双下标仅对 `Array` 宿主识别，未识别 `requires` 继续抛错失败关闭；`SlotBuf.set` 越界抛 `INDEX_OUT_OF_BOUNDS` 时经 `ownArgs: [1]` 自动释放 `own item` 零泄漏；`jrt_tests.ts` G-37 全键守卫同步覆盖全部 5 个新键。 |
| **FC-3** | `ownership_checker.ts` `as_mut_slice()` `rootPath` 与 `placeWriteError` 全消费点 | 内建 `(Vec \| [N]T).as_mut_slice()` 穿透为 `{ ...rootPath(recv), indexed: true }`（用户遮蔽 `Vec` 不穿透）：① `two_mut(mut v.as_mut_slice(), mut v.as_mut_slice())` 与 `read_and_mut(v, mut v.as_mut_slice())` 报 `E0106`；② `var s = v.as_mut_slice()` 经 `checkExpr` 查 `val v` 报 `E0106`、冻结 `v` 报 `E0202`，求值后宿主 `v` 进入 `FrozenByView(s)`；③ `val v; v.as_mut_slice().len()` 报 `E0106`；④ `f(mut v.as_slice())` / `v.as_slice().swap(...)` 报 `E0106` 且输出 `AF1` 专属 `fixRecipe`。 |
| **FC-4** | `ownership_checker.ts` `elemFrozen`（`!ef`）四载体产生与传播消费点 | 穿过任意单点切片/容器下标（不含区间切片 `[a..b]`）派生的 ① `originOf` 子视图与复合包裹（结构体/枚举/元组/数组/可空）及闭包捕获初值、② `hostLockTokens` 模式/位置借用与可空窄化锁（内联 `outer.as_slice()[0]` 绝不退化为 `"temp"` 空锁）、③ `erasedOrigin` 栈 `dyn`/`mut dyn` 擦除、④ `for` 元素遍历，统一吸入全部源根令牌并打 `!ef`；跨函数 `FlowImpl` 经 `retEf`/`destsEf` 透传 `!ef`；`markRo` 与 `arena_ownership.ts` 4 助手完整保留 `!ef` 不互吞。 |
| **FC-5** | `ownership_checker.ts` `elemFrozen` 切片侧与宿主侧双向拦截全 AST 消费点 | 源根存在活跃 `!ef` 期间：① 切片侧全部 6 类写消费点（直接赋值 `s[i] = rhs`、复合赋值 `s[i] += rhs`、字段赋值 `s[i].f = rhs`、`mut` 实参 `f(mut s)`/`f(mut s[i])`、`mut self` 接收者 `s.swap(...)`/`s[i].mut_m()`、`mut dyn` 擦除、`mut` 闭包捕获）统一经 `frozenPlace` → `elemFrozenHit` 报 `E0202`；② 宿主侧写/清空/出借/`own`/`drop`（含 `in:xs` 形参与 `ArenaMutSlice` `bind:m`）经 `frozenHit` 报 `E0202`；③ 整绑定重绑 `s = other_slice` 与无 `!ef` 的 `D233` 顶层切片转手（`H03`/`P3`/`P8`～`P13`/`r05`）零误拒。 |
| **FC-6** | `ownership_checker.ts` 内联单点切片下标 `UniqueMove` 按值复制消费点 | `consumeInitBody` / `evalProducedValue` / `checkReturnConsume` 对 `rootPath === null` 但经单点切片下标（`singleSliceIndexBase(e) !== null`，如 `val item: Vec<i64> = outer.as_slice()[0]`）的 `UniqueMove` 位置统一走 `copyPlace` 报 `E0211`（穿过 `gc` 报 `E0208`），绝不当成新构造右值放行。 |
| **FC-7** | `jrt.ts` `[N]T` 切片共享 `Cell` 回写（`D336`）与序列 `swap` 不变量 | ① `a.as_slice()`、`a.as_mut_slice()` 与 `a[lo..hi]` 共用 `demote` 懒缓存的 `Rec.elemCells` 双向代理，写元素与 `swap` 实时反映到原 `Rec.f[k]`，`copy(rec)` 不共享 `elemCells`，`NeedsDrop`/`gc` 元素经 `withTransientCompositeRoot` 精确析构且 0 双析构、0 漏根；② `Vec.swap` / `Slice.swap` 必须交换既有 `Cell.value` 并递增两端 `Cell.gen++`（严禁替换 `Cell` 对象引用），`ArenaMutSlice` 上对 `i`/`j` 两端调 `arenaSliceElemWriteCheck`。 |
| **FC-8** | `jrt.ts` `SlotBuf` 新原语与已占用槽下标安全边界 | ① `elemLoc` / `uindexAt` 对 `SlotBuf` 越界或命中未占用空槽一律分别抛 `Fault("INDEX_OUT_OF_BOUNDS")` / `Violation("UNCHECKED_OOB")`；② 已占用槽覆写与字段 `mut` 借用保持 `len` 与占用位图恒定，闭包抛可恢复故障时槽位仍完好；③ `set` 替换满槽旧值与 `clear` 清空槽位在含 `gc` 载荷时全程经 `withTransientCompositeRoot` 保活防 `GC_AUDIT_MISSED_ROOT`，`clear` 先摘槽再析构防重入双析构；④ `for x in sb` 仍报 `E0345`、`sb[0..1]` 仍报 `E0339`。 |
| **FC-9** | `decl_check/check.ts` `checkWritableIndexChain` 只读下标 `mut` 拦截（`D338` 后半） | 覆盖全部 7 类写位置消费点（`AssignStmt` 非末尾下标 `x[i].f = v`、复合赋值 `x[i] += v`、`CallExpr` `mut` 实参 `f(mut x[i])`、管道合成 `mut`、`mut self` 接收者 `x[i].mut_m()`、`mut dyn` 擦除、`mut` 捕获）：凡前缀经非区间单点下标且宿主为既无 `index_mut_place` 也无 `@operator("[]=")` 的具体类型，一律拒绝报 `E0339`。 |
| **FC-10** | `decl_index` / `member_access` / `borrow_cfg` / `gen` / `jrt` `D341` `[]T`&`[N]T` 扩展分派与 `P4b` | ① `member_access.ts` 对 `TypeSlice`/`TypeArray`/`BUILTIN_HOSTS` 统一经 `pickProvider`（覆写与未覆写 Trait 默认方法同路径），`borrow_cfg/build.ts` 同步登记 `"[]T"`/`"[N]T"` 保证 `mut self` 与返回视图 `FlowImpl` 生效；② `gen.ts` `implOwner` / `emitGenericMethodCall` 与 `jrt.ts` `recvNode` 对 `[]T` 统一头 `"[]"`、对 `[N]T` 统一头 `"arr"`（含 `const N` 实参字典与 `arrLen`），跨模块与包外可见性仍受 `D340` `buildVisibleImplFilter` 守卫。 |
| **FC-11** | `gen.ts:4836` `staticPath` & `check.ts:280` `mod.fn` 函数值发射 | 模块限定自由函数作值（如 `apply(s, mod.head2)`、赋值/返回函数值、以及泛型 `apply(x, mod.id)`）按 `e.declKey` / `importAliases` 解析到 `this.fns`，非泛型直发 `f.js`，泛型按 `noteGenericFnValue` 注解经 `genericFnLead` 包装；未解析或非函数成员继续失败关闭不静默放行。 |
| **FC-12** | `P-37` 全案收官门禁与零漂移 | `builtin-check` / `attr-check` / `grammar-check` / `diag-check` 四项零漂移，`E42` 通过，`regress` 与 `--catalog` 一致，`impact_scan` 0 预测外差异，`fuzz` 默认与 `--gc-audit=stress` 双档 0 健全性缺陷。 |

---

### 0.4 探针、测试维度、Fuzz 种子与撤回变异规划

1. **静态语料固化（`compiler/tests/spec_corpus/`，一分支一文件）**：
   - **`E0202/`（`D335` + `D337`）**：固化 `p1g`、`p1k`、`r01a`、`r01b`（形参 + 内联临时拆单文件）、`r01c`（`some(p)`）、`r02`（双切片 + `mut` 形参）、`r03`（闭包捕获初值、结构体包裹、元组包裹）、`r04`（`handle` 写守卫 + `ArenaMutSlice`）、以及复合写 `s[i] += rhs` / `s[i].field = rhs` / `s[i].mut_method()` / `s.swap(0, 1)` / `for x in r { s[0] = ... }` / `outer[0].as_slice()` + `s[0] = ...` / `fn[mut s]()` 全部独立反例文件，及不同字段 `two.a` vs `two.b` 与非重叠作用域正例；
   - **`E0106/`（`BG1` + `AF1`）**：固化 `two_mut(mut v.as_mut_slice(), mut v.as_mut_slice())`、`read_and_mut(v, mut v.as_mut_slice())`、`val v; v.as_mut_slice()`、`val v; v.as_mut_slice().len()`、`f(mut v.as_slice())`（验证 `AF1` `fixRecipe` 含 `as_mut_slice`）；正例 `f(mut v.as_mut_slice())`、`f(mut a.as_mut_slice())`、`r05`；
   - **`E0211/`（`r01c` 内联单点切片复制）**：固化 `val item: Vec<i64> = outer.as_slice()[0]` 报 `E0211`；
   - **`E0339/`（`D338` 后半 + `SlotBuf`）**：固化 `r07`（`f(mut s[0])`）、`s[0].mut_method()`、`s[0].field = v`、`s[0] += 1`（只读 `@operator("[]")` 各独立一文件）、`SlotBuf` 区间切片 `sb[0..1]` 报 `E0339`；并同步更新 `E0339-N164.jn`/`E0339-N165.jn`；
   - **多模块包语料（`D341` + `P4b`）**：固化 `r03`（`[]T` 扩展 Trait，含 `mut self` 与返回视图 `FlowImpl` 悬垂逃逸 `E0207` 检查）、`r04`（`[N]T` 含 `const N` 扩展 Trait）、`P4b`（`BUILTIN_HOSTS` `String`/`str`/`i64` 调用未覆写 Trait 默认方法）与 `mod.fn`（非泛型 + 泛型）作高阶函数实参。
2. **运行期与端到端执行单测（`exec_tests.ts` / `jrt_tests.ts` / `builtins/run_tests.ts`，正例内置 `jenny check` 零诊断前置校验）**：
   - `p1a`/`p1d`/`p1h`/`UniqueMove` 定长数组与 `Vec`/`[]T` 原地 `swap`（含持有外层切片 `val s = v.as_slice()` 验证 `Cell` 身份保活、`ArenaMutSlice` `swap` 校验、越界抛 `INDEX_OUT_OF_BOUNDS`）；
   - `SlotBuf<T>` `set`/`swap_slots`/`clear` + 已占用槽读写下标 + 空槽读/写抛 `INDEX_OUT_OF_BOUNDS` + `SlotBuf<Entry<i64, gc Node>>.set` 替换旧满槽与 `clear` 在 `--gc-audit=stress` 下零漏根零泄漏 + `HashMap.modify` 闭包抛可恢复故障时桶与 `len` 100% 完好；
   - `p2_arena_subslice`（`ArenaStr`/`ArenaSlice`/`ArenaMutSlice` 区间子切片）+ `D341` 端到端运行（`[]T`/`[N]T` 扩展 Trait、`P4b` 默认方法、`mod.fn` 值传递）。
3. **本批次 Fuzz 种子规划**：
   - 本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 号段 `[598707000, 598708000)` 现已用至 `598707004`；经与全局 `docs/tests/fuzz_seeds.json` 核对去重，实施阶段拟顺序取 **`598707005`** 追加进本批次表（`phase: "IMPLEMENTING"`），跑默认档与 `--gc-audit=stress` 各一次 `node tools/fuzz.ts --n 3000 --seed 598707005 --show 0`（严禁改全局表）。
4. **撤回变异规划（导出副本上做，5 刀必红）**：
   - **M1**：撤回 `placeRoots` / `hostLockTokens` 对内联临时切片 `outer.as_slice()[0]` 的 `Origin` 并入，确认 `r01b` 固化用例漏报 `E0202` 变红；
   - **M2**：撤回 `rootPath` 对 `recv.as_mut_slice()` 的穿透，确认 `two_mut(mut v.as_mut_slice(), mut v.as_mut_slice())` 漏报 `E0106` 变红；
   - **M3**：让 `jrt` `Vec.swap` 交换 `Cell` 对象引用而非交换 `Cell.value`，确认既有切片观察 / `D336` 回写单测变红；
   - **M4**：允许 `SlotBuf` `elemLoc` 写入未占用空槽，确认空槽写抛 `INDEX_OUT_OF_BOUNDS` 单测变红；
   - **M5**：撤回 `D338` 后半 `checkWritableIndexChain` 只读 `@operator("[]")` 的 `mut` 借用检查，确认 `r07` 固化用例漏报变红。

---

### 0.5 待用户裁定项

无。

---

### 0.6 请验收线确认项

以下 4 项均有现行规范或已拍板提案（`P-37 v2` / `P-36 v2`）明确依据，仅请核对线确认工程口径：

1. **`r01c` 第 23 行 `val item: Vec<i64> = outer.as_slice()[0]` 的精确诊断码（依据：`core/02 §4.1` & 基线 `copyPlace` 实测）**：
   - 基线 `34bdd520` 实测：`val item1: Vec<i64> = outer[0]` 与 `val item2: Vec<i64> = r[0]` 均由 `copyPlace` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`（现行编译器不支持 `ValStmt` 下标建借用绑定），仅 `outer.as_slice()[0]` 因 `rootPath === null` 绕过了 `copyPlace`。本单在 `consumeInitBody` / `evalProducedValue` / `checkReturnConsume` 对 `singleSliceIndexBase(e) !== null` 补齐同口径 `copyPlace` 检查，使 `val item = outer.as_slice()[0]` 与 `r[0]` 同报 `E0211`；而全部合法借用产生点（`if outer.as_slice()[0] is Hold(v)`、`if r[0] is some(p)`、`val d: dyn Peek = outer.as_slice()[0]`、`for x in outer.as_slice()`）均精准报 `E0202`。请确认此口径。
2. **`elemFrozen` 同源覆盖 `Vec`/`[N]T`/`SlotBuf` 单点下标与 `for` 借用（依据：`P-37` §3.1.2、`core/03 §3.2`）**：
   - 为同时封死对称漏洞“先 `var s = outer.as_slice()`，再经 `val ev = outer[0].as_slice()` 或 `for x in outer` 借元素，再经 `s[0] = ...` 覆写”，本单对 `Vec`/`[N]T`/`SlotBuf` 单点下标与全部 `for` 元素借用同样给源根令牌打 `!ef`。经 §0.1.2 纸面逐格核验，对全部 `D233` 正例（`E0106-P3/P8/P9/P10/P12/P13`、`H03`/`H09`/`H12`/`H13`/`H21`）与 `r05`（标量读取无视图亦无 `lockSrc`）100% 零误拒。请确认。
3. **存量语料 `E0339-N164.jn` / `E0339-N165.jn` 随 `P-37`（`P37-Q8 = A`）同步更新（依据：`P-37` 附录 D）**：
   - `E0339-N164.jn` 与 `E0339-N165.jn` 原为 P-31 #19 守卫“未声明 `index_place`/`index_mut_place` 的内建类型报 `E0339`（非 `E0348`）”（原选 `SlotBuf` 且误写不存在的 `SlotBuf.with_cap(4)`）。因 `P-37` 已拍板为 `SlotBuf` 开放读写下标，本单拟将这两文件改为仍无 `index_place`/`index_mut_place` 的内建类型（如 `String` 单点下标读取与 `Range<i64>` 单点下标写入，使用合法构造），并同步更新 `compiler/tests/builtins/run_tests.ts:1017` 断言，另增 `SlotBuf` 禁区间切片 `sb[0..1]` 报 `E0339` 语料。请确认。
4. **两项 SOP §4.3 门槛内同触点连带修复（依据：`next/01 §3.4`、`core/02 §4.6`）**：
   - ① `decl_check/check.ts:280` `leafCompat` 对模块限定泛型函数作值 `mod.fn` 补调 `noteGenericFnValue`（~5 行）；② `ownership_checker.ts:4995` `closure` `mut` 捕获补调 `checkFrozen`（~2 行）。两项均满足同触点、规范明文、≤30 行、边界可控 4 项门槛，拟随本单一次修完。请确认。

---

### 0.7 影响面预测（`impact-predict`）

说明：`compiler/tools/impact_scan.ts` 扫描全仓（含 `docs/tests/` 归档探针，排除 `docs/design/archive/`），仅对两树内容相同的 `.jn`/`.jni` 做诊断前后比对。**存量 `compiler/tests/spec_corpus/`、`library/builtin/`、`library/std/`、`benchmarks/` 均为 0 预测外变化**（`E0339-N164`/`N165` 因随 `P-37 Q8=A` 同步更新归入“两边内容不同”）。第 0 步初列 17 份历史归档探针（`expected_new_reject` 9 + `expected_new_accept` 5 + `expected_other_change` 3）；实施期全仓 `impact_scan` 实测 `expected_new_reject` 9/9 与 `expected_new_accept` 5/5 100% 精确命中，`other_change` 另检出 4 份原含错误的历史只读探针/v2.0 归档文件（均精确命中本单设计卡项：`widen_closure.jn` 与 `b13_closure_mut_capture.jn` 命中连带修复 `fn[mut]` `checkFrozen` 补出 `E0202`、`u19_trait_default_self.jn` 命中 `D341`/`P4b` 消除 `i64.mk` 多余 `E0339`、`library/archive/v2.0_std/slice/sort.jn` 命中 `elemFrozen` 补出 5 条 `E0202`），已一并补列至 `expected_other_change`：

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1g_vec_slice_alias_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1k_callee_rebind_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r01a_pat_borrow_two_slices.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r01b_pat_borrow_param_and_temp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r01c_narrow_and_val_item.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r02_dyn_erasure_slice_elem.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r03_closure_and_struct_wrap.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r04_handle_and_arena_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r07_readonly_idx_mut_borrow.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p31_builtin_probes/cases/t08_slotbuf_index_read.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p31_builtin_probes/cases/t09_slotbuf_index_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r03_slice_ext_slice/main.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r03_slice_ext_slice/main.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r04_slice_ext_array/main.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_d105_acceptance_probes/widen_closure.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/b13_closure_mut_capture.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h06_own_self_view.jn",
    "docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/unchk/u19_trait_default_self.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r10_slotbuf_modify_deadlock/inplace.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p4_slotbuf_index.jn",
    "library/archive/v2.0_std/slice/sort.jn"
  ]
}
```

---

## 实施记录（2026-12-03）

- **实施提交**：`063d740e`（代码、内建真值、生成物、规范卷、语料、单测、提案状态、台账、批次 fuzz 种子与 `regression_catalog.md`）
- **状态**：🔎 自检通过，待独立验收（全部改动均为**根本解决**，零临时补丁、零新增平行侧表）

### 1. 做了什么

1. **内建真值源、前置条件管线与核心规范同批收官（根本解决，`BG1` / `BG3` / `BG6`）**：
   - `compiler/src/frontend/rd_parser.ts:1830-1835`、`compiler/src/sema/builtin_sync.ts:1822`、`compiler/src/sema/builtin_index.ts`、`docs/design/specs/next/09_attributes_registry.md:29`：开放 `@builtin(builtin_op, op = "slice_range", ret_view = "none")` 且严格限定仅 `meta.kind === "ref_ctor"` 宿主使用；`STRING_FAMILY_HOSTS` 纳入 `"ArenaStr"`；
   - `compiler/src/sema/builtin_sync.ts:754-880`：扩展 `builtinPreconditionEntries` 识别 `swap` 双下标（`Vec`/`Slice` `< self.len()`、`Array` `< N`）与 `SlotBuf` 单/双下标 `index_lt_cap`（`< self.cap()`）；
   - `library/builtin/{vec,scalars,slots,arena}.jni`：登记 `Vec`/`[]T`/`[N]T.swap`（`drops = "none"`）、`Vec`/`[N]T.as_mut_slice`（`ret_view = "selfPlace"`）、`SlotBuf.{set,swap_slots,clear}` 与已占用槽 `index_place`/`index_mut_place`、`ArenaStr`/`ArenaSlice`/`ArenaMutSlice` `slice_range`（`ArenaStr` 带 `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`）；执行 `builtin-sync` 与 `attr-sync` 同步 `builtins.gen.ts`、`builtins_ast.gen.ts`、`next/10_builtins_registry.md`（56 类 / 3 错误 / 50 常量 / 553 方法，11 属性）；
   - 同步核心规范卷：`core/01_types.md` §2、`core/02_ownership_and_borrowing.md` §3.5 / §4.3（按核对补充 #2a 明文覆盖 `Vec`/`[N]T`/`SlotBuf` 单点下标与 `for` 元素借用，注明依据 `core/02 §4.4`、`core/03 §3.2`、`D335`）、`core/03_views_and_origin.md` §3.2 / §3.3、`surface/03_stdlib_surface.md` §2–§3。
2. **序列 `as_mut_slice`、`AF1` 诊断处方与 `elemFrozen`（`!ef`）根治 `D335`/`D337`（根本解决）**：
   - `compiler/src/verify/arena/arena_ownership.ts` + `compiler/src/verify/ownership_checker.ts`：引入正交令牌标志 `!ef`（与 `!ro` 并列支持 `[!ro][!ef]`，零平行侧表），经 `FlowImpl.retEf`/`destsEf` 跨函数透传；`placeRoots`（变异锚点 M1）对切片单点下标 `s[i]`/`outer.as_slice()[0]` 透传 `originOf(cur.target)` 并盖 `!ef`、对容器单点下标与 `ForStmt` 源根同样盖 `!ef`；`elemFrozenHit` + `frozenPlace`（除整变量切片重绑外）在可变切片元素写/复合写/字段写/方法 `mut self`/`mut` 实参/`mut dyn`/`mut` 捕获双向校验 `!ef`，`frozenHit` 放行 `in:` 与 `arena_tok:bind:` 携带 `!ef` 时命中；100% 保活 `D233` 正例；
   - `ownership_checker.ts:908,4221`（变异锚点 M2）：`rootPath(e, allowAsMutSlice)` 与 `placeWriteError` 穿透内建 `(Vec | [N]T).as_mut_slice()`；`err()` 增可选 `fixRecipe`，为 `f(mut v.as_slice())` / `v.as_slice().swap(...)` 输出 `AF1` 针对性修复建议；
   - `ownership_checker.ts:2364`（FC-6）：新增 `copyTempSliceIndex` 拦截内联单点切片下标 `val item = outer.as_slice()[0]` 报 `E0211`（与 `r[0]`/`outer[0]` 统一口径）；
   - **连带修复项 2（SOP §4.3，根本解决）**：`ownership_checker.ts` `closure` `c.mode === "mut"` 补调 `this.checkFrozen(ident, c.span, "mut 捕获")`（依据 `core/02 §4.6`）。
3. **`SlotBuf` 已占用槽下标（`BG3`）、`D338` 后半与 `D341` 扩展 Trait / `mod.fn`（根本解决）**：
   - `decl_check/call_sig.ts` + `synth.ts`：新增 `indexElemOf` 独立承接 `SlotBuf` 单点下标（不污染 `ForStmt`），在 `synth.ts` 前置查 `lookupBuiltinOp` 避免 `sb[0..1]` 叠报 `E0345`；
   - `decl_check/check.ts:300`（变异锚点 M5）：新增 `checkWritableIndexHost`（FC-9 显式排除 `[]T`/`[N]T`/`Vec`/`SlotBuf`/`arena` 防误杀）与 `checkWritableIndexChain`，在 7 类可写消费点校验 `@operator("[]=")`/`index_mut_place` 存在性（缺报 `E0339`），并同步更新 `ownership_checker.ts` `placeWriteError` 避免 `s[0].x = 2` 叠报 `E0106`；
   - `decl_check/{decl_index,member_access}.ts` + `borrow_cfg/build.ts` + `gen.ts` + `jrt.ts`：打通 `[]T`/`[N]T`（含 `const N`）扩展 Trait 索引、查找、借用流分析、静态直发与运行期 `recvNode` `{ head: "arr", args, arrLen }` 分派，并补齐 `BUILTIN_HOSTS` 未覆写 Trait 默认方法（`P4b`）及 `staticPath` 模块限定函数值 `mod.fn` 发射；
   - **连带修复项 1（SOP §4.3，根本解决）**：`decl_check/{check,post_inst,unprovable}.ts` 经 `modFnOf` 支持泛型 `mod.fn` 作高阶函数值。
4. **`jrt.ts` 定长数组双向回写（`D336`）、序列 `swap` 与 `SlotBuf` 运行时原语（根本解决）**：
   - `jrt.ts:5838`：`Rec.elemCells` + `Cell.arrayBacking` + `ensureArrayElemCells` 实现 `[N]T` 切片双向同步（`copy(rec)` 不拷贝 `elemCells`）；
   - `jrt.ts:7993`（变异锚点 M3）：`swapVec`（交换 `Cell.value` + `gen++` 保持外切片同步）、`swapSlice`（含 `arenaSliceElemWriteCheck`）、`swapArray` 与 `as_mut_slice`；
   - `jrt.ts:5986,7927`（变异锚点 M4）：`slotSet` / `slotSwapSlots` / `slotClear`（维护 `gcElemTypeIdx`/`gcElemTypeDicts` 与 `withTransientCompositeRoot` 保活）与 `elemLoc`/`uindexAt` 已占用槽读写（空槽/越界抛 `INDEX_OUT_OF_BOUNDS`/`UNCHECKED_OOB`）。
5. **语料、单测、台账与提案同步**：
   - 新增 42 条独立单分支语料（`E0106-N82..N86/P25..P26`、`E0202-N111..N131/P30..P31`、`E0207-N83`、`E0211-N112`、`E0339-N200..N204/P59..P63`）并按核对补充 #3 更新 `E0339-N164`/`N165` 至 `Range<i64>`；
   - 更新 `builtins/run_tests.ts`（32/32）、`jrt_tests.ts`（140/140，含 FC-16 / G-37 守卫与 #140 M3/M4 靶标）、`exec_tests.ts`（180/180，新增 #176～#180 含 `--gc-audit=stress` 0 漏根与 `AF1` `fixRecipe`）；
   - 更新 `P-37` 提案卷首与 `proposal/README.md` 状态、`BG1`/`BG3`/`BG6`/`D335`～`D338`/`D341`/`BI1`/`AF1` 台账轨迹、`regression_catalog.md` 与批次 `fuzz_seeds.json`（登记 `598707005`）。

### 2. 失败关闭防线（FC-1～FC-12）代码回填

| 编号 | 落点（`文件:行号`） | 核验状态 |
| :---: | :--- | :---: |
| **FC-1** | `compiler/src/frontend/rd_parser.ts:1830-1835`、`compiler/src/sema/builtin_sync.ts:1822` | ✅ 已由 `builtin-check` + `builtins/run_tests.ts` T32 验证 |
| **FC-2** | `compiler/src/sema/builtin_sync.ts:754-880`、`compiler/runtime/jrt.ts` `checkBuiltinPreconditions` + `jrt_tests.ts` G-37 守卫 | ✅ 全部 5 新键纳入 G-37 全键守卫 |
| **FC-3** | `compiler/src/verify/ownership_checker.ts:856,908,4221` + `checkPlaceWritable` `fixRecipe` | ✅ `E0106-N82..N86/P25..P26`、`exec_tests` #180、变异 M2 |
| **FC-4** | `compiler/src/verify/ownership_checker.ts:2909` + `:2557` `recordFlowImplEdge`（`retEf`/`destsEf`）+ `originOfCore`/`erasedOrigin`/`hostLockTokens`/`ForStmt` + `arena_ownership.ts` | ✅ 过程内 `E0202-N111..N131` + 变异 M1；跨调用 `FlowImpl.retEf`/`destsEf` 首轮漏锁，返工轮已由 `E0202-N132`/`N133`/`N134`、`E0207-P37` 及变异 M6(V2)/M7(V2b) 补齐锁死 |
| **FC-5** | `compiler/src/verify/ownership_checker.ts:3130` `elemFrozenHit` + `frozenHit`/`frozenPlace` | ✅ `E0202-N111..N131/P30..P31`、`D233` 全绿 |
| **FC-6** | `compiler/src/verify/ownership_checker.ts:2364` `copyTempSliceIndex` | ✅ `E0211-N112`（`r01c` 内联单点切片复制） |
| **FC-7** | `compiler/runtime/jrt.ts:5838` `ensureArrayElemCells` + `:7993` `swapVec`/`swapSlice`/`swapArray` | ✅ `jrt_tests` #140、`exec_tests` #176、变异 M3 |
| **FC-8** | `compiler/runtime/jrt.ts:5986` `elemLoc` + `:7927` `slotSet`/`slotSwapSlots`/`slotClear` | ✅ `jrt_tests` #140、`exec_tests` #177/#178（stress 档）、变异 M4 |
| **FC-9** | `compiler/src/verify/decl_check/check.ts:300` `checkWritableIndexChain` + `checkWritableIndexHost` | ✅ `E0339-N200..N203`、`E0106-P25`/`E0339-P59`、变异 M5 |
| **FC-10** | `decl_check/{decl_index,member_access}.ts`、`borrow_cfg/build.ts`、`gen.ts:1885`、`jrt.ts:7373` | ✅ `E0207-N83`、`E0339-P60..P62` |
| **FC-11** | `compiler/src/backend/js/gen.ts` `staticPath` + `decl_check/{check,post_inst,unprovable}.ts` | ✅ `E0339-P63`（非泛型 + 泛型 `mod.fn` 实跑） |
| **FC-12** | 四大 `*-check` + G4 `063d740e` 导出副本 `regress.ts` + `--catalog` + `impact_scan` + 双档 `fuzz` | ✅ 全绿 |

### 3. 验证实测（全部为提交态实测数字）

1. **G2 写用例跑红基线（未改编译器前）**：
   - `cd compiler && node tools/spec_corpus.ts`：`共 2996 条：run 2935/2974 通过`（新增 42 + 更新 2 条中 39 条在基线上变红，存量 0 回归）。
2. **G4 独立导出副本全量回归（提交 `063d740e`，`git archive 063d740e` 导出至 `/tmp/jenny-g4-bp3`）**：
   - `cd /tmp/jenny-g4-bp3/compiler && node tools/regress.ts`：**45 / 45 项通过**（耗时 195.4 秒）：
     - `E1` grammar-check / `E2` diag-check（144 码 / 28 别名 / 26 panic） / `E3` attr-check（11 属性） / `E26` builtin-check（56 类 / 3 错误 / 50 常量 / 553 方法）：零漂移通过；
     - `E15` 规范审计：178 条（D1 20、D2 0、D3 13、D3f 26、D4 69、D5 50；`ZERO_DEBT_VOLUMES` 0 违例）；
     - `E16` 规范语料：共 2996 条，`run 2974/2974` 通过，gap 18，known 4；
     - `E18` `jrt_tests.ts`：140 passed；`E19` `tsc -p .`：0 错误；`E20` `exec_tests.ts`：180 passed；
     - `E23` 差分：接受且干净 628，未验证 245，健全性缺陷 `0（内存）/ 0（类型）`，审计缺陷 `0`；
     - `E24` 默认 fuzz（seed 1 × 1000）：接受 99，拒绝 597，健全性缺陷 `0 / 0`，审计缺陷 `0`；
     - `E27` 视图逃逸矩阵 1206 格 0 异常；`E28` 类型矩阵 0 异常；`E29` 规则矩阵 960 格 0 异常；`E34` 能力缺口门禁 3081 单元 / 接受 873 / capability 跳过 0；`E42` 形式化差分 `predicate 120/120, matrix 198/198`。
   - `node tools/regress.ts --catalog`：**310 / 310 ID 一致**；
   - `npm --prefix tools run typecheck`：**0 错误**；`compiler/tests/builtins/run_tests.ts`：**32 / 32 通过**。
3. **全仓 `impact_scan`（基准 `develop` 导出副本 vs 当前树）**：
   - 当前树 7707 文件；可比 7653；只在当前 48（新增语料）；内容不同 6（`E0339-N164/N165` + 4 `.jni`）；
   - 结果：相同 7632；新增拒绝 9（9/9 全部在 `expected_new_reject`）；新增接受 5（5/5 全部在 `expected_new_accept`）；其他诊断变化 7（7/7 全部在 `expected_other_change`，含实施期补列的 4 份原含错误的历史只读探针/v2.0 归档文件）；`library/builtin`、`library/std`、`benchmarks/` 与存量 `spec_corpus/` **0 预测外变化**；
   - 核对补充 #6 确认：`p36/r03_slice_ext_slice/ext.jn(.jni)` 与 `p36/r04_slice_ext_array/ext.jn(.jni)` 诊断未变化。
4. **双档 `fuzz`（批次种子 `598707005`，`--n 3000 --show 0`）**：
   - **默认档**：`语料种子 2590；变异体 2056（跳过 944）；参考执行累计 341375 步；R5b 不可达语句变多 0；接受 335（干净 245，未验证 90，健全性缺陷 0（内存）/ 0（类型））；拒绝 1721；审计缺陷 0`；
   - **`--gc-audit=stress` 档**：`语料种子 2590；变异体 2056（跳过 944）；参考执行累计 341375 步；R5b 不可达语句变多 0；接受 335（干净 245，未验证 90，健全性缺陷 0（内存）/ 0（类型））；拒绝 1721；审计缺陷 0`。
5. **`patch_census.py`（对照 `develop` 导出副本）**：
   - 合计：`S 69 (+0) | F 27 (+0) | T 9 (+0) | R 275 (-1) | W 125 (+0) | K 41 (+0) | G 11 (+1, decl_check/check.ts)`；新增代码注释 0 个裸 `R<数字>` 标记。
6. **导出副本 5 组撤回变异（`/tmp/jenny-mut-bp3`，执行完毕已删除，全部变红）**：
   - **M1**（撤回 `ownership_checker.ts:2911` `placeRoots` 切片单点下标 `Origin` + `!ef`）：`spec_corpus.ts --only=E0202-N115,E0202-N116` → `exit=1`，`E0202-N115`（`r01b`）与 `E0202-N116`（`r01c` `some(p)`）**双双失败（均缺 `E0202`，`run 0/2`）**；
   - **M2**（撤回 `ownership_checker.ts:922,4221` `as_mut_slice` 穿透）：`spec_corpus.ts --only=E0106-P25,E0106-N85,E0106-N86` → `exit=1`，`E0106-P25` 失败（多 `E0106`）；
   - **M3**（`jrt.ts:8003` `swapVec` 改为交换 `Cell` 引用而非交换 `.value`）：`jrt_tests.ts` → `exit=1`，`jrt_tests.ts:8175` 断言失败 `10n !== 20n`；
   - **M4**（`jrt.ts:5987` `elemLoc` 撤回 `SlotBuf` 空槽 `INDEX_OUT_OF_BOUNDS`）：`jrt_tests.ts` → `exit=1`，`jrt_tests.ts:8190` 断言失败 `Missing expected exception: SlotBuf 空槽下标须抛 INDEX_OUT_OF_BOUNDS`；
   - **M5**（`decl_check/check.ts:300` 撤回 `checkWritableIndexChain`）：`spec_corpus.ts --only=E0339-N200,E0339-N201,E0339-N202` → `exit=1`，`E0339-N200` 与 `E0339-N201` 双双失败（均缺 `E0339`）。

### 4. 没做 / 交接

- 按范围排除：未给 `as_slice(self)` 打 `!ro`（留观 `AF1`）、未编写 `library/std/` 业务模块（留 `std_factory`）、未改全局 `docs/tests/fuzz_seeds.json`、未触碰基线既有 `D351`（裸 JS `string` 调用户 `str` Trait 方法 `recvNode`，交接单未列入本单）。
- 留待验收线收尾：验收通过后将 `P-37` 卷首、`proposal/README.md` 与台账 `BG1`/`BG3`/`BG6`/`D335`～`D338`/`D341` 推进至“已验收”。

---

## 返工实施记录（2026-12-03，补锁 `FlowImpl.retEf` / `destsEf`）

- **返工起因**：首轮独立验收（[`2026-12-03_builtin_prep_3_acceptance.md`](../../tests/2026-12-03_builtin_prep_3_acceptance.md)）确认 9 项实现均为根本解决，但检出 `core/03 §3.3` 新增的“`elemFrozen` 跨调用传播”（`FlowImpl.retEf` / `destsEf`）在首轮 `E0202-N111..N131` 中未实际覆盖，撤回变异 V2 / V2b 后全仓门禁仍绿，按 `test_gap` 退回补锁死用例并更正台账/日志中跨函数覆盖表述。
- **返工提交**：`69c7b989`（4 组新增语料 + `D335` 台账追加更正子项）及本收尾文档提交（不改编译器实现代码）。

### 1. 新增锁死语料（4 组，一分支一文件）

1. **`compiler/tests/spec_corpus/E0202/E0202-N132.jn`**（单模块 `retEf`）：`fn first(r: []Vec<i64>) -> []i64 { return r[0].as_slice() }`，调用方 `val ev = first(r)` 存活期经同源别名切片 `wipe(mut s)` 覆写元素，报 `E0202`；
2. **`compiler/tests/spec_corpus/E0202/E0202-N133/`**（跨模块 `retEf`，多文件包 `Tapestry.toml` + `a.jni` + `a.jn` + `case.jn`）：跨模块限定调用 `a.first_view(r)` 返回 `r[0].as_slice()`，调用方经同源别名切片 `s[0] = own e` 覆写元素，报 `E0202`；
3. **`compiler/tests/spec_corpus/E0202/E0202-N134.jn`**（`mut` 去向 `destsEf`）：`fn put(r: []Vec<i64>, mut h: H) { h.e = r[0].as_slice() }` 后经同源别名切片 `s[0] = own e` 覆写元素，报 `E0202`；
4. **`compiler/tests/spec_corpus/E0207/E0207-P37.jn`**（正例锁合法返回）：从只读切片形参返回 `r[0].as_slice()` 及其调用 `good()` 零诊断通过，`jenny run --fn good` 实跑断言 `ev.len() == 2 && ev[0] == 42 && ev[1] == 99` 返回 `pass`（在 `develop` 基线导出副本上实测误报 2 条 `E0207`：L8 `place:r 不在 Legal(ret) 中` + L17 `语句级临时对象`）。

### 2. 导出副本两刀撤回变异实测（`/tmp/jenny-mut-bp3-rework`，测完已删除）

- **M6（V2，撤回 `ownership_checker.ts:2568` `recordFlowImplEdge` 写 `retEf`）**：
  - 命令：`node tools/spec_corpus.ts --only=E0202-N132,E0202-N133,E0202-N134,E0207-P37` → **`exit=1`**；
  - 精确变红输出行：
    - `| E0202-N132 | run | M5 | E0202 | - | ❌ 失败（缺 E0202） |`
    - `| E0202-N133 | run | M5 | E0202 | - | ❌ 失败（缺 E0202） |`
    - `命中 4 / 3000 条；run 2/4 通过`
- **M7（V2b，撤回 `ownership_checker.ts:2584` `recordFlowImplEdge` 写 `destsEf`）**：
  - 命令：`node tools/spec_corpus.ts --only=E0202-N132,E0202-N133,E0202-N134,E0207-P37` → **`exit=1`**；
  - 精确变红输出行：
    - `| E0202-N134 | run | M5 | E0202 | - | ❌ 失败（缺 E0202） |`
    - `命中 4 / 3000 条；run 3/4 通过`

### 3. 返工 G4 导出副本实测（提交 `69c7b989`，`/tmp/jenny-g4-bp3-rework`，测完已删除）

- `cd /tmp/jenny-g4-bp3-rework/compiler && node tools/regress.ts`：**45 / 45 项通过**（耗时 191.7 秒）：
  - `E16` 规范语料：共 **3000 条**，`run 2978/2978` 通过，gap 18，known 4；
  - `E18` `jrt_tests.ts`：140 passed；`E19` `tsc -p .`：0 错误；`E20` `exec_tests.ts`：180 passed；
  - `E23` 差分：接受且干净 **629**（+1 `E0207-P37`），未验证 245，健全性缺陷 `0（内存）/ 0（类型）`，审计缺陷 `0`，拒绝且违例 **312**（+3 `E0202-N132`/`N133`/`N134`）；
  - `E24` 默认 fuzz（seed 1 × 1000）：接受 74（干净 58，未验证 16），拒绝 618，健全性缺陷 `0 / 0`，审计缺陷 `0`；
  - `E34` 能力缺口门禁：**3085** 个单元，接受 **874**，capability 跳过 0；`E42` `predicate 120/120, matrix 198/198`。
- `node tools/regress.ts --catalog`：**310 / 310 ID 一致**。
- 台账与清单补正：`docs/ledger/compiler.md` `D335` 状态轨迹末尾只追加返工更正子项；`docs/design/specs/tests/regression_catalog.md` 同步更新 `E16`/`E23`/`E24`/`E34`。

---

## 需留意事项（告知）

1. **历史归档探针与 v2.0 归档在 `impact_scan` 中的预期变化（21 份，含 4 份实施期实测补列 `other_change`）**：全仓 `impact_scan` 实测 `expected_new_reject` 9/9 与 `expected_new_accept` 5/5 与第 0 步预测完全一致；`other_change` 较第 0 步初列多出 4 份原本即含错误的历史只读探针/v2.0 归档文件（`widen_closure.jn`、`b13_closure_mut_capture.jn`、`u19_trait_default_self.jn`、`library/archive/v2.0_std/slice/sort.jn`），均精确对应本单设计卡条款，已透明补列入 `expected_other_change`。`library/builtin`、`library/std`、`benchmarks/` 与存量 `spec_corpus/` 均为 0 预测外变化。
2. **`var s = v.as_slice(); for x in v { s[0] = x }` 行为收紧（核对补充 #2c）**：因 `for` 元素借用统一对源根打 `!ef`（依据 `core/02 §4.4` 与 `core/03 §3.2`），即使元素为平凡标量 `i64`，在 `for x in v` 循环体内经同源切片 `s` 写入元素现统一报 `E0202`（基线 `check`/`run` 原均通过）；已固化为显式反例 `E0202-N128.jn` 及 `exec_tests` #180，全仓活跃代码与存量语料 0 新增拒绝。
3. **`.jnsum`（`flow_summary.ts`）暂不序列化 `ro`/`ef` 标记（核对补充 #8）**：`FlowImpl` 的 `retRo`/`destsRo` 与本单新增同构字段 `retEf`/`destsEf` 目前仅存于内存分析态，`.jnsum` 尚未序列化上述标记且当前无消费方；未来接通跨包预编译 `.jnsum` 消费时需一并补齐字段序列化。
4. **两项 SOP §4.3 同触点连带修复（均为根本解决）**：① `decl_check/{check,post_inst,unprovable}.ts` 经 `modFnOf` 支持泛型 `mod.fn` 作值（`next/01 §3.4`）；② `ownership_checker.ts` `fn[mut]` 捕获补 `checkFrozen`（`core/02 §4.6`）。
5. **台账留观项**：`AF1` 保持“观察中”（已落地 `as_mut_slice` 与 `mut v.as_slice()` 的 `E0106` `fixRecipe`，待 `Orch-Std-4` / `Wave 1A` 遥测复盘）；`BI1` 保持“开放”（第一层序列收尾与 `D341` 已就绪，待 Wave 1A 落地 `StrExt`/`SliceExt`/`CharExt` 后关闭）；`D351`（`jrt.ts` `recvNode` 裸 JS `string` 调用户 `str` Trait 方法）不在本单交接清单内，保持开放留后续单。

## 流程摩擦

无。
