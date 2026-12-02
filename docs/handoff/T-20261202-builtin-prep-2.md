# T-20261202-builtin-prep-2：`std` Phase 1.1 内建清障第 2 片（`Builtin-Prep-2`）—— 字符串 UTF-8 只读字节视图、`BI1` 方案 C 第一层 9 项高频方法、`char` 编解码与根治 `D170`（`BG2` + `D170` + `BI1`第一层）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-builtin-prep`](../orchestrator/batches/B-20261202-builtin-prep/plan.md) 第 2 单，**依赖 `T-20261202-builtin-prep-1` 合入**，**带第 0 步（`step0_required: true`）**。
- **所属计划与提案：** [`2026-11-28_phase1_std_construction_plan.md`](../plan/2026-11-28_phase1_std_construction_plan.md) §3.2 门禁 G2 `Builtin-Prep-2`；落实已拍板提案 [`P-37 v2`](../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md)（§3.2、§6 第 2 片及附录 C.2 #2、附录 D `P37-Q2`）与 [`P-36 v2`](../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md)（附录 D `P36-Q3 = 方案 C` 第一层下沉方法）。
- **分支和起点：** 编排器在 `T-20261202-builtin-prep-1` 合入 `develop` 后从最新基准创建 `orch/T-20261202-builtin-prep-2`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不单独交；由第 0 步在任务日志开头核对实时 `HEAD` 触点与影响面预测。
- **规范变更级别：** A 级已拍板提案分步落地（第 2/3 步：同批更新 `core/01 §1.3/§3`、`next/09` `ret_view = "static"`、`string.jni`/`scalars.jni` 真值源、`builtin-sync` 生成物、检查器/`gen`/`jrt`/`arena_rt` 与语料）。
- **落地的提案：** [`P-37`](../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md) 第 2 步 & [`P-36`](../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) `P36-Q3 = C` 第一层（全案状态翻转留第 3 单）。
- **台账：** 关闭 [`BG2`](../ledger/builtin_gaps.md#bg2)、[`D170`](../ledger/compiler.md#d170)，推进 [`BI1`](../ledger/builtin_inherent_impl.md#bi1) 第一层。

## 用户已定（2026-12-02 `P-37` & `P-36` 附录 D 拍板结论）

1. **`@builtin(builtin_fn)` 开放 `ret_view = "static"` + UTF-8 只读字节视图与字节构造（`P37-Q2`）**：
   - 在 `rd_parser.ts` 与 `builtin_sync.ts` 中允许 `@builtin(builtin_fn)` 使用 `ret_view = "static"`（对齐 `builtin_op` 已支持的 `"static"`）；
   - `string.jni`：`StrError` 增补 `InvalidUtf8 = "byte sequence is not valid UTF-8"`（同步按 `P-37` 附录 C.2 #2 将 `jrt.ts` 中 `StrError` 的历史手写变体表改为与 `ArenaError` 一致从 `BUILTIN_ERRORS_ALL` 派生登记！）；
   - `String` 新增 `from_utf8(bytes: []u8) -> String ! StrError`（按 RFC 3629 严格拒绝超长编码、代理项 `U+D800..U+DFFF` 与 `> U+10FFFF`，非法抛 `StrError.InvalidUtf8`）与 `from_utf8_lossy(bytes: []u8) -> String`（非法最大前缀替换为 `U+FFFD`）；
   - `String`（`ret_view = "selfPlace"`）、`str`（`ret_view = "selfIn"`）、`literal`（`ret_view = "static"`）统一新增：`as_bytes(self) -> []u8`（**在 `ownership_checker.ts` 恒打 `!ro` 只读标记**，经该切片写元素或 `mut` 出借一律报 **`E0106`**，死守 UTF-8 不变式）、`byte_at(self, i: isize) -> u8`（`requires 0 <= i && i < self.len()`，越界抛 `INDEX_OUT_OF_BOUNDS`）、`is_char_boundary(self, i: isize) -> bool`（`i < 0 || i > self.len()` 返回 `false`，永不故障）；
   - `scalars.jni` `impl char` 新增：`from_u32(v: u32) -> char?`、`len_utf8(self) -> isize`（`1..=4`）、`encode_utf8(self, mut dst: []u8) -> isize`（`requires dst.len() >= self.len_utf8()`，不足抛 `INDEX_OUT_OF_BOUNDS`）。
2. **`BI1` 方案 C 第一层封闭 9 项高频零分配方法下沉 `builtin`（`P36-Q3 = C`）**：
   - `String`（`ret_view = "selfPlace"`）/ `str`（`ret_view = "selfIn"`）/ `literal`（`ret_view = "static"`）新增 5 项：`trim(self) -> str`（剥离首尾 ASCII 空白 `0x09..=0x0D` 与 `0x20`）、`starts_with(self, prefix: str) -> bool`、`ends_with(self, suffix: str) -> bool`、`contains(self, pat: str) -> bool`、`find(self, pat: str) -> isize?`（返回首处匹配 UTF-8 字节偏移，空模式 `""` 返回 `0`）；
   - `char` 新增 4 项：`is_ascii(self) -> bool`（`<= 0x7F`）、`is_ascii_digit(self) -> bool`、`is_ascii_alphabetic(self) -> bool`、`is_ascii_whitespace(self) -> bool`（`0x09`, `0x0A`, `0x0C`, `0x0D`, `0x20`，对齐 Rust `char::is_ascii_whitespace`）。
3. **彻底根治并关闭 `D170`（6 处完整触点）**：
   - 将 `jrt.ts` 中 `String`/`str`/`literal` 的 `len`、`builtinLenForPrecond`、`slice(start, len)`（返回 `StrError`）、`sub_string(start, len)`（返回 `StrError`）、区间切片 `s[lo..hi]`（越界或非 UTF-8 码点边界统一抛可恢复故障 **`INDEX_OUT_OF_BOUNDS`**，对齐 `P-31` #15 与 `string.jni` `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`）以及 `arena_rt.ts` 的 `ArenaStr.len` 全部统一为 UTF-8 字节长度与字节偏移；
   - **必改联动点 `gen.ts` `forStmt`（起草时约 `:3197-3201`）与 `jrt.ts` 字符串迭代**：确保 `for ch in s` 与 `for ch in s.iterate()` 按 UTF-8 解码游标逐个产出 `char`（严禁再用已变为 UTF-8 字节数的 `rt.len(s)` 去下标索引码点数组 `[...text]`！）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **实时 `HEAD` 触点核对**：
   - 核对 `jrt.ts` 与 `arena_rt.ts` 中所有读取字符串 `.length` 或 `[...s]` 的位置（含 `len`、`slice`、`sub_string`、`sliceRange`、`ArenaStr`、`alloc_str`、`StrError` 登记处 `:1130-1135`）以及 `gen.ts` `forStmt` 字符串循环发射代码，列成逐行表确保无一遗漏；
   - 核对 `ownership_checker.ts` 中 `!ro` 只读来源令牌的生成与检查路径（确认 `String.as_bytes()` 同时保留 `Place(s)` 宿主冻结——在 `b` 存活期禁止 `s.clear()`/`s.push_str(...)` 报 `E0202`，且对 `b[0] = 1` / `f(mut b)` 报 `E0106`！）；
   - 核对 `String.trim()` 返回 `str` 视图时的 `FlowImpl` / `Origin`（确认临时值 `String.from_str(" a ").trim()` 逃逸照常报 `E0207`，`literal` `" a ".trim()` 具有 `Static` 来源可自由返回）。
2. **影响面预测（`impact-predict`）**：确认存量语料对 `D170` 修复与 `StrError` 真值对齐零意外回退（若有历史单测锁死了旧手写 `StrError` 变体名或 UTF-16 长度，在第 0 步精确列出）。

## 1. 必读

- 提案与台账：[`P-37 v2`](../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md) §3.2、§5、§6、附录 C.2 #2、附录 D；[`builtin_inherent_impl.md`](../ledger/builtin_inherent_impl.md) §4.3（方案 C 封闭清单）；[`builtin_gaps.md`](../ledger/builtin_gaps.md) `BG2`；[`compiler.md`](../ledger/compiler.md) `#d170`。
- 归档探针：[`p3_utf8_d170.jn`](../tests/2026-12-02_p37_builtin_probes/p3_utf8_d170.jn)。
- 规范与源码：[`core/01 §1.3 & §3`](../design/specs/core/01_types.md)、[`next/09`](../design/specs/next/09_attributes_registry.md)、[`library/builtin/string.jni`](../../library/builtin/string.jni)、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)、[`rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts)、[`builtin_sync.ts`](../../compiler/src/sema/builtin_sync.ts)、[`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)、[`gen.ts`](../../compiler/src/backend/js/gen.ts)、[`jrt.ts`](../../compiler/runtime/jrt.ts)、[`arena_rt.ts`](../../compiler/runtime/arena_rt.ts)。

## 2. 要做什么

1. **真值源与规范同批更新**：
   - 扩展 `rd_parser.ts` / `builtin_sync.ts` 放开 `@builtin(builtin_fn, ret_view = "static")`；
   - 更新 `string.jni` 与 `scalars.jni`（`char`），运行 `cd compiler && node src/jenny.ts builtin-sync`；
   - 同步更新 `core/01_types.md`（§1.3 `char`、§3 字符串方法与 UTF-8 字节真值）与 `next/09_attributes_registry.md`。
2. **检查器、代码生成与 `jrt` / `arena_rt` 实现**：
   - 在 `ownership_checker.ts` 为 `as_bytes` 产物打上 `!ro`（同时保持 `String.as_bytes()` 对宿主 `String` 的 `FrozenByView` 冻结）；
   - 将 `jrt.ts` `StrError` 改为从 `BUILTIN_ERRORS_ALL` 派生；实现 `from_utf8`（严格 RFC 3629）、`from_utf8_lossy`、`as_bytes`、`byte_at`、`is_char_boundary`、5 个高频查询方法及 `char` 7 个新增方法；
   - 完成 `D170` 6 处 UTF-8 字节语义切换与 `gen.ts` `forStmt` 字符串码点迭代修复。
3. **语料与执行单测**：
   - 新增静态语料：`s.as_bytes()` 写入 `b[0] = 65` 或 `f(mut b)` 报 `E0106`；`b` 存活期修改 `s.push_str("x")` 报 `E0202`；临时 `String.from_str(" hi ").trim()` 返回逃逸报 `E0207`，`" hi ".trim()`（`literal`）返回合法；
   - 新增运行期单测（含多字节中文 `"你好"` 6B、重音 `"éa"` 3B、4 字节 Emoji `"🦀"` 4B）：断言 `.len()`、`.as_bytes().len()`、`ArenaStr.len()` 全等；`"🦀"[0..4]` 通过而 `"🦀"[0..1]` 抛 `INDEX_OUT_OF_BOUNDS`；`s.slice(0, 1)` 返回 `err(StrError.InvalidUtf8Boundary)`；`for ch in "é🦀a"` 精确迭代 3 次且产出码点正确；`from_utf8` 对超长编码 `[0xC0, 0x80]`、代理项 `[0xED, 0xA0, 0x80]`、截断尾部均返回 `err(StrError.InvalidUtf8)`；`find` 在多字节串上返回精确 UTF-8 字节偏移并可直接作 `s[idx..]` 切片起点；同步更新 `regression_catalog.md`。
4. **台账同步**：在 `builtin_gaps.md` 将 `BG2` 改为“已修，待验收线关闭”，在 `compiler.md` 将 `D170` 改为“已修，待验收线关闭”，在 `builtin_inherent_impl.md` `BI1` 状态轨迹追加第一层 9 项高频方法已落地。

## 3. 不做什么

- 不触碰 `swap`/`as_mut_slice`/`D335`/`D336`/`D337`/`SlotBuf`/`arena.jni` `slice_range`/`D341`（归第 3 单 `Builtin-Prep-3`）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步发现存量已验收测试依赖非 UTF-8 字节长度或存在规范冲突。

## 5. 完成标准

1. `impact_scan` 0 预测外差异；`builtin-check` 与全部四个 `*-check` 零漂移；`E42` 通过。
2. `cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致；`npx tsc -p .` 与 `npm --prefix tools run typecheck` 0 错误。
3. 从本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 取未用种子登记并跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`，健全性缺陷 `0 / 0`。
4. **撤回变异（导出副本上做，每刀必红，记输出行）**：
   - **M1**：去掉 `as_bytes` 的 `!ro` 标记，确认 `var s: String = ...; var b = s.as_bytes(); b[0] = 65` 漏报 `E0106` 变红；
   - **M2**：回退 `gen.ts` `forStmt` 的字符串 UTF-8 迭代修改，确认 `for ch in "é🦀a"` 单测越界崩溃变红；
   - **M3**：放宽 `from_utf8` 允许 UTF-16 代理项字节序列 `[0xED, 0xA0, 0x80]`，确认 RFC 3629 负例变红；
   - **M4**：回退 `ArenaStr.len` 至 JS `.length`，确认多字节 `ArenaStr` 长度单测变红。
5. `node tools/preflight.ts --task T-20261202-builtin-prep-2 --base origin/develop` 退出码 `0`。
6. 补全任务日志并在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- 对抗探针重点测：4 字节 Emoji `"🦀"` 在 `String`/`str`/`literal`/`ArenaStr` 四种载体上的 `.len()`、`[lo..hi]`、`for ch in s`、`find` 字节偏移闭环；`String.as_bytes()` 的 `!ro`（禁写元素）+ `Place(self)`（禁销毁/扩容源串）双重保护；RFC 3629 畸形 UTF-8 边界序列；
- 验收通过时将 `BG2` 与 `D170` 总览状态改为“已验收”并追加轨迹。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261202-builtin-prep-2` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。
