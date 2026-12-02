# T-20261202-builtin-prep-2 任务日志（`Builtin-Prep-2`）

- **任务 ID**：`T-20261202-builtin-prep-2`（串行批次 `B-20261202-builtin-prep` 第 2 单）
- **基准 `HEAD`**：`a13291a2`（分支 `orch/T-20261202-builtin-prep-2`，对照 `develop` `b81bb302`）
- **当前状态**：📋 第 0 步设计卡完成，待核对线确认后进入实施
- **交接单**：[`docs/handoff/T-20261202-builtin-prep-2.md`](../../handoff/T-20261202-builtin-prep-2.md)
- **落实提案**：[`P-37 v2`](../../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md) 第 2/3 步（§3.2、§6 第 2 片、附录 C.2 #2、附录 D `P37-Q2`）与 [`P-36 v2`](../../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md)（附录 D `P36-Q3 = 方案 C` 第一层 9 项高频零分配方法）
- **关联台账**：关闭 [`BG2`](../../ledger/builtin_gaps.md#bg2)、[`D170`](../../ledger/compiler.md#d170)，推进 [`BI1`](../../ledger/builtin_inherent_impl.md#bi1) 第一层

---

## 0. 第 0 步设计卡

### 0.1 实时 `HEAD` 触点扫描与流水线逐阶段核对

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段流水线逐段核查（基准 `a13291a2`），确认**零新增平行状态表、零新增模块级可变状态（`E37` 零新增，`runtime/` 严守无顶层可变实例）、零按裸名索引的第二张表**：

| 流水线阶段 | 涉及触点（`文件:行号`） | 现状实测核对结论 | 本单是否修改 |
| :--- | :--- | :--- | :---: |
| **0. 单一真值源与规范卷** | `library/builtin/string.jni` (`:21-167`)<br>`library/builtin/scalars.jni` (`:448-450`, `:1306-1310`)<br>`docs/design/specs/core/01_types.md` (`:55-68` §1.3, `:145-200` §3)<br>`docs/design/specs/surface/03_stdlib_surface.md` (`:69-77` §4)<br>`docs/design/specs/next/09_attributes_registry.md` (`:29`)<br>`docs/design/specs/next/10_builtins_registry.md`（生成物）<br>`docs/design/specs/tests/regression_catalog.md` | 1. `string.jni` `StrError` 现仅有 3 变体（缺 `InvalidUtf8`）；`String` / `str` / `literal` 缺 `as_bytes`、`byte_at`、`is_char_boundary`、`trim`、`starts_with`、`ends_with`、`contains`、`find`，`String` 缺 `from_utf8` / `from_utf8_lossy`；<br>2. `scalars.jni` `impl char` 现仅有 `to_string`、`as`、`try_as`，缺 `from_u32`、`len_utf8`、`encode_utf8`、`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`；<br>3. `next/09` `:29` `@builtin` 参数说明未明列 `builtin_fn` 的 `ret_view = "static"`（改后同步跑 `attr-sync`/`attr-check` 验证 `compiler/src/attributes/registry.gen.ts` 一致）。 | ✅ 修改真值源 + 规范卷，`builtin-sync` / `attr-sync` 同步生成物 |
| **1. 前端解析与门禁** | `compiler/src/frontend/rd_parser.ts` (`:1799-1810`, `:1822-1823`)<br>`compiler/src/attributes/registry.gen.ts`（`attr-sync` 生成物） | `rd_parser.ts:1804` 对 `builtin_fn` / `method_meta` 仅放行 `ret_view = "selfIn" \| "selfPlace"`，而 `:1823` 对 `builtin_op` 已放行 `"static"`；需在 `:1804` 同步放开 `"static"`（用于 `literal.as_bytes` 与 `literal.trim`）。不增新关键字或语法产生式。 | ✅ 仅放开 `rd_parser.ts:1804` `ret_view = "static"` |
| **2. Core 去糖、名字解析与内建同步管线** | `compiler/src/core/builtin_precond_hosts.ts` (`:9-55`)<br>`compiler/src/sema/builtin_sync.ts` (`:105`, `:125`, `:542`, `:680-819`, `:947`, `:993-1005`, `:1855-1856`)<br>`compiler/src/sema/builtin_index.ts` (`:33`, `:310-311`)<br>`compiler/src/sema/builtins.ts` (`:64`)<br>`compiler/src/sema/builtins*.gen.ts`（生成物） | 1. `retView` 类型在 `builtin_sync.ts`、`builtin_index.ts`、`builtins.ts` 均收窄为 `"selfIn" \| "selfPlace" \| null`，须扩为 `"selfIn" \| "selfPlace" \| "static" \| null` 并在 `builtin_sync.ts` 补齐宿主与 `ret_view` 一致性校验；<br>2. `String`/`str`/`literal` 已在 `BUILTIN_PRECOND_HOST` 与 `NEXT10_HOST_TO_PRECOND_HOST` 中登记，新增 `byte_at` 的 `requires 0 <= i && i < self.len()` 自动命中现有 `index_lt_len` 规则；<br>3. `char.encode_utf8` 的 `requires dst.len() >= self.len_utf8()` 触及 `D283`/`G-37` 失败关闭门禁：须在 `builtin_precond_hosts.ts` 补登记 `char` 宿主并在 `builtin_sync.ts` 新增 `slice_len_ge_self_utf8` 前置规则（仅限 `char` 宿主）。 | ✅ 修改同步管线与宿主表，`builtin-sync` 生成 `builtins*.gen.ts` |
| **3. 静态检查（`decl_check` / `ownership_checker` / `borrow_cfg` / `flow_summary`）** | `compiler/src/verify/ownership_checker.ts` (`:329`, `:970`, `:2219-2226`, `:2462-2469`, `:2800-2809`, `:2822-2864`, `:2901-2933`, `:3406-3536`, `:3817-3873`)<br>`compiler/src/verify/decl_check/{call_sig,member_access}.ts`<br>`compiler/src/verify/flow_summary.ts` | 1. **`decl_check` 零改造即可贯通**：`call_sig.ts:777` 与 `member_access.ts:79` 已统一查 `BUILTIN_FUNCS` / `BUILTIN_METHODS`（含 `char.from_u32`、`String.from_utf8`、`String.from_utf8_lossy` 及全部实例方法），`SCALARS` 已含 `char`；<br>2. **`ownership_checker.ts:3509-3514`（`callApply`）**：尚未处理 `rv === "static"`（需补 `else if (rv === "static") apply("static", -1, "ret")`）；且需为 `(String \| str \| literal).as_bytes` 产物结果统一打 `!ro`（保留宿主根令牌使 `frozenHit` `:2913` 经 `tokInfo` 正常冻结源 `String` 报 `E0202`，同时 `checkOriginWritable` `:3838` 遇 `inf.ro` 报 `E0106`）；<br>3. **关键漏洞检出（跨函数 `FlowImpl` `!ro` 丢失）**：`checkRetView` (`:2464`) 与 `absorbDest` (`:2222`) 写 `curImpl.ret`/`curImpl.dests` 时经 `tokRootForm` 剥离了 `!ro`，且 `callApply` (`:3520-3529`) 消费 `FlowImpl` 时未透传 `!ro`；若不修补，包装函数 `fn f(mut s: String) -> []u8 { return s.as_bytes() }` 或 `fn g(s: str) -> []u8 { return s.as_bytes() }` 或 `struct Box { s: String }; fn h(mut b: Box) -> []u8 { return b.s.as_bytes() }` 会洗白 `!ro` 导致可写 `String` 底层字节！拟在 `FlowImpl` 增可选只读边集 `retRo`/`destsRo`（保持 `ret`/`dests` 根形不变以 100% 兼容 `flow_summary_tests.ts:1434` `T54` 与 `.jnsum` v1），并在 `checkOriginWritable` 叠加解析源类型为 `String`/`str`/`literal` 的纵深拒绝。 | ✅ 仅改 `ownership_checker.ts`（`decl_check`/`borrow_cfg`/`flow_summary` 零破坏） |
| **4. 代码生成与参考执行（`gen` / `jrt` / `arena_rt`）** | `compiler/src/backend/js/gen.ts` (`:3199-3480`, `:5345`, `:5520`)<br>`compiler/runtime/jrt.ts`（见下方 §0.1.1 逐行清点表）<br>`compiler/runtime/arena_rt.ts` (`:48`, `:188`, `:551-585`, `:730-737`, `:765-798`, `:964-989`)<br>`compiler/runtime/profiler.ts` (`:581-591`, `:966-978`) | 1. **`gen.ts:5345`**：`SCALARS.has("char")` 与 `owner === "String"` 已直发 `rt.callStatic(...)`，零改动即支持 `char.from_u32` 与 `String.from_utf8*`；<br>2. **`gen.ts` `forStmt` 共 3 条非区间循环发射路径**：`:3266-3312`（`@safe` `for ch in arena_str`）、`:3318-3428`（经 `gc` 路径 `for ch in g.s`）、`:3429-3479`（普通 `for ch in s` / `s.iterate()`），全部以 `if ($i >= rt.len(view)) break; elem = rt.index(view, $i); $i += 1n` 步进——`rt.len` 改为 UTF-8 字节长后 3 条路径均会越界崩溃，须统一改为 UTF-8 解码游标步进（并在循环体之前更新 `$i` 以保 `continue` 语义）；<br>3. **`profiler.ts`**：`onStringAlloc` (`:585`) 与 `onArenaBumpStr` (`:968`) 已使用 `utf8ByteLength(text)`，与本次 UTF-8 字节真值天然一致，无需修改；<br>4. **`jrt.ts` 与 `arena_rt.ts`**：须将全部字符串偏移/长度统一为单一 UTF-8 字节坐标系（详表见 §0.1.1），并将 `StrError` 从 `BUILTIN_ERRORS_ALL` 派生（`P-37` 附录 C.2 #2）。 | ✅ 修改 `gen.ts`、`jrt.ts`、`arena_rt.ts` |
| **5. 形式化预言机与既有门禁守卫** | `formal/`、`compiler/tools/formal_diff.ts`<br>`compiler/tests/runtime/jrt_tests.ts` (`:2441-2691`)<br>`compiler/tests/runtime/exec_tests.ts` (`:3843-3863`)<br>`compiler/tests/builtins/run_tests.ts` | 1. `formal/` 与 `formal_diff.ts` 零引用本次改动方法或 `StrError`；<br>2. `jrt_tests.ts:2441`（G-37 守卫）严格校验 `BUILTIN_PRECONDITIONS` 全键与 `PROBES` 一一对应，`:2560`（D283 守卫）严格校验 `NEXT10_HOST_TO_PRECOND_HOST` / `BUILTIN_PRECOND_HOSTS` 与 `builtinHostOf` 1:1 对齐，须同步扩充 `String.byte_at`/`str.byte_at`/`literal.byte_at`/`char.encode_utf8` 与 `char` 宿主样例；<br>3. `exec_tests.ts:3843-3863` 仅测 ASCII 串 `"abc"` 的 `StrError.OutOfBounds`，与本次修复完全兼容。 | ✅ 同步扩充 `jrt_tests.ts`、`exec_tests.ts`、新增语料 |

#### 0.1.1 `jrt.ts` 与 `arena_rt.ts` 字符串 `.length` / `[...` / 切片 / `StrError` 实时 `HEAD` 逐行清点表

检索目录：`compiler/runtime/`；检索正则：`isText|isStr|\.sb\b|liveText|staticStrView|asStr\(|checkStrSliceBoundary|builtinLenForPrecond|ArenaStr|alloc_str|StrError|\[\.\.\.`。全部命中位置逐行核对如下：

| 文件:行号 | 符号 / 位置 | 现行实现（基线 `a13291a2`） | 本单改造 |
| :--- | :--- | :--- | :--- |
| `jrt.ts:423-426` | `interface StrBuf` | `{ res: Res \| null; text: string }`（无 UTF-8 字节缓存） | 扩充可选 `readonly bytes?: Uint8Array`，由单一纯函数 `strBufBytes(sb)` 返回缓存或编码后的 UTF-8 `Uint8Array`（零顶层可变实例，遵守 `E37`） |
| `jrt.ts:797-816` | `builtinHostOf` | 未识别 `isChar(base)` | 补充 `if (isChar(base)) return BUILTIN_PRECOND_HOST.char` |
| `jrt.ts:826-910` | `checkBuiltinPreconditions` | 无 `slice_len_ge_self_utf8` 规则分支 | 增加 `slice_len_ge_self_utf8`：经可选 `sliceLenOf` 校验实参为存活 `[]u8` 视图（非切片抛 `TypeConfusion`、悬垂抛 `UAF`/`STALE_REF`）且长度 `>= selfLen`，不足抛 `Fault("INDEX_OUT_OF_BOUNDS")` |
| `jrt.ts:1188` | `arenaHost.checkStrBoundary` | 接收 `txt: string`（UTF-16 切片文本）并调 `checkStrSliceBoundary` | 改为接收 UTF-8 `bytes: Uint8Array` 与字节偏移 `(lo, hi)`，统一调 `checkUtf8SliceBoundary(bytes, lo, hi, site)` |
| `jrt.ts:1225-1230` | `StrError` 登记 | 历史手写 4 变体（`OutOfRange`/`InvalidUtf8`/`InvalidSyntax`/`Overflow`），缺真值变体且未登记 `errorCodeNames` | 仿 `ArenaError`（`:1209-1220`）从 `BUILTIN_ERRORS_ALL` 派生全部 4 个真值变体（`InvalidUtf8`/`InvalidUtf8Boundary`/`OutOfBounds`/`DynamicLiteralPoolDisabled`）与声明文案，并登记 `errorCodeNames` (`"builtin.StrError"`) |
| `jrt.ts:5377-5385` | `literal` / `string` | `sb: { res, text }` | 构造 `StrBuf` 时附 `bytes: utf8Encode(text)` |
| `jrt.ts:5400-5408` | `asStr` | `hi: v.sb.text.length`（❌ UTF-16） | 改为 `hi: strBufBytes(v.sb).length`（UTF-8 字节长） |
| `jrt.ts:5411-5416` | `text` | `liveText(v.sb).slice(v.lo, v.hi)`（❌ UTF-16） | 新增 `textBytes(s, site): Uint8Array`（校验 `arenaChunk?.freed` 与 `liveBytes(v.sb)` 后取 `subarray(v.lo, v.hi)`）；`text(s, site)` 在全段时直返 `v.sb.text`，子段按严格 UTF-8 解码 |
| `jrt.ts:5693-5696` | `len` | `BigInt([...this.text(d, site)].length)`（❌ 标量数，`D170`） | 改为 `BigInt(this.textBytes(d, site).length)`（UTF-8 字节数） |
| `jrt.ts:5799-5815` | `subSlice` | `this.text(w, site).length`（❌ UTF-16）与 UTF-16 代理检查 | `w.sb !== null` 分支改用 `bytes = this.textBytes(w, site)`、`n = BigInt(bytes.length)`、`checkUtf8SliceBoundary(bytes, Number(i), Number(j), site)`，返回 UTF-8 字节偏移子视图（保留 `arenaChunk`） |
| `jrt.ts:5831-5836` | `checkStrSliceBoundary` | 仅查 UTF-16 尾代理 `0xDC00..0xDFFF`（❌，`D170`） | 替换为 `checkUtf8SliceBoundary(bytes, lo, hi, site)`：检查 `isUtf8CharBoundary(bytes, lo) && isUtf8CharBoundary(bytes, hi)`，非法抛 `Fault("INDEX_OUT_OF_BOUNDS")` |
| `jrt.ts:6127-6129` | `staticStrView` | `hi: s.sb.text.length`（❌ UTF-16） | 改为 `hi: strBufBytes(s.sb).length` |
| `jrt.ts:6890-6899` | `index`（区间切片 `s[lo..hi]`） | 重复检查 `txt.length`（❌ UTF-16）且丢失 `arenaChunk` | 统一委托 `this.subSlice(this.asStr(base, site), lo, hi, site)`（单定义处，自动保 UTF-8 字节边界与 `arenaChunk`） |
| `jrt.ts:6944-6951` | `index`（整数下标 `rt.index(str, i)`） | `[...this.text(base, site)]`（原供 `forStmt` 按码点下标用） | 新增 `strNextChar(target, byteOffset, site)` 供 `gen.ts` `forStmt` 按 UTF-8 解码游标步进（O(1) 单字符解码，返回 `{ elem: tmpRval(char), next: bigint }`）；原 `rt.index` 文本码点路径仅作向后兼容对照（撤销 `gen.ts` 改动即触发 M2 越界红） |
| `jrt.ts:7351-7378` | `decodeUtf8Bytes` | 使用默认 `TextDecoder("utf-8", { fatal: true })`（❌ 未传 `ignoreBOM: true` 会吞掉前导 `U+FEFF` 破坏 `ensures result.len() == bytes.len()`；且未严格拒非切片实参） | 重写为 `extractU8SliceBytes(arg, site)`（校验 `[]u8` 视图存活与元素 `isInt`，非切片抛 `TypeConfusion`）+ 显式纯 TS RFC 3629 严格解码器 `decodeUtf8Strict`（显式拒超长编码、代理项 `0xD800..0xDFFF`、`> 0x10FFFF`、截断/孤立续字节，完整保留 BOM `U+FEFF`）与最大非法子序列替换解码器 `decodeUtf8Lossy`（每段最大非法前缀替换单个 `U+FFFD`，保留 BOM） |
| `jrt.ts:7481-7492` | `callStatic` `String` / `char` | `String.from_utf8` 已存在但走旧 `decodeUtf8Bytes`；缺 `String.from_utf8_lossy` 与 `char.from_u32` | `String.from_utf8` 切到 `decodeUtf8Strict`；新增 `String.from_utf8_lossy` 走 `decodeUtf8Lossy`；新增 `char.from_u32(v: u32) -> char?`（校验 `isInt`、合法 Unicode 标量值 `0..=0xD7FF \| 0xE000..=0x10FFFF` 返 `char`，否则返 `null`） |
| `jrt.ts:7937-7978` | `builtinLenForPrecond` | `String`/`str`/`literal` 返回 `null`（`D170` 挂账）；无 `char` 分支 | `String`/`str`/`literal` 返回 `BigInt(this.textBytes(base, site).length)`；新增 `BUILTIN_PRECOND_HOST.char` 返回 `BigInt(charUtf8Len(base.c))`（`1n..=4n`） |
| `jrt.ts:8241-8245` | `builtin` `len`/`byte_len`/`is_empty` | `this.text(base, site).length`（❌ UTF-16） | 改为 `this.textBytes(base, site).length`（`len` 返 `this.int(..., "isize")`） |
| `jrt.ts:8272-8293` | `builtin` `contains`/`starts_with`/`ends_with`/`find`/`trim` | `find` 用 UTF-16 `indexOf`（❌）；`trim` 用 Unicode `.trim()` 且构造脱钩 `litStr` 丢失 `sb`/`arenaChunk`（❌） | 全部切到 UTF-8 字节实现：`find` 返回首处匹配 UTF-8 字节偏移（空模式返 `0n`，未命中返 `null`，`isize`）；`trim` 仅剥离首尾 ASCII 空白 `0x09..=0x0D \| 0x20` 并返回挂载原 `w.sb` 与 `w.arenaChunk` 的字节子视图；新增 `as_bytes`（构造 `[]u8` 视图并挂接宿主 `w.arenaChunk` 或 `w.sb.res` 保持 UAF/STALE_REF 实时检测）、`byte_at`（前置已验界，返回 `u8`）、`is_char_boundary`（越界返回 `false`，永不故障） |
| `jrt.ts:8320-8332` | `builtin` `slice` / `sub_string` | 用 UTF-16 `txt.length` 与 `txt.slice`，未查 UTF-8 边界，丢 `arenaChunk`（❌，`D170`） | 改为 UTF-8 字节越界返 `err(StrError.OutOfBounds)`、非码点边界返 `err(StrError.InvalidUtf8Boundary)`；`sub_string` 解码字节子区间新建 `String`；`slice` 返回保持 `w.sb`/`w.arenaChunk` 的字节偏移子视图 |
| `jrt.ts:8692-8702`, `:8735-8736` | `char` 方法 & `FaultCode.name` / `variant_name` | `char` 仅有 `to_string`；后两处内联构造 `StrBuf` 未设 `bytes` | 新增 `isChar(base)` 闭集分派：`len_utf8`、`encode_utf8`（前置已验 `dst.len() >= len_utf8`，逐字节经 `this.lwrite(this.elemLoc(dst, BigInt(k), site), ...)` 安全写回）、`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`（`0x09/0x0A/0x0C/0x0D/0x20`）；后两处 `StrBuf` 同步附 `bytes` |
| `arena_rt.ts:551-585` | `arenaAllocStr` | `chargeAlloc(..., txt.length)` 与 `len: txt.length`（❌ UTF-16，`D170`） | 编码 UTF-8 `bytes`，空串判 `bytes.length === 0`，`chargeAlloc(..., bytes.length)`，`sb` 存 `bytes`，`len: bytes.length` |
| `arena_rt.ts:765-798` | `arenaSubSlice` | `p.strBuf.text.slice(p.base, p.base + p.len)`（❌ UTF-16） | 按 `strBufBytes(p.strBuf).subarray(p.base, p.base + p.len)` 调 `host.checkStrBoundary(sliceBytes, Number(lo), Number(hi), site)`，`base`/`len` 保持 UTF-8 字节偏移 |
| `arena_rt.ts:964-989` | `makeSliceView` (`ArenaStr`) | `lo: ptr.base, hi: ptr.base + ptr.len` | `ptr.base`/`ptr.len` 已统一为 UTF-8 字节坐标，空串同步附 `bytes: new Uint8Array(0)`，与 `jrt.ts` `View` 100% 同构 |

#### 0.1.2 全仓存量碰撞与 `D170` 兼容性检索留痕

1. **新增方法名与存量 `E0339` 碰撞扫描**：
   - 检索目录：`compiler/tests/spec_corpus/`、`compiler/tests/runtime/`、`compiler/tests/builtins/`
   - 正则：`\.(as_bytes|byte_at|is_char_boundary|trim|starts_with|ends_with|contains|find|from_utf8|from_utf8_lossy|from_u32|len_utf8|encode_utf8|is_ascii|is_ascii_digit|is_ascii_alphabetic|is_ascii_whitespace)\b`
   - 实测结果：`E0339/` 语料 **0 碰撞**。
2. **存量非 ASCII 字符串 `.len()` / `.slice()` / `.sub_string()` / `[..]` / `for` 扫描（核查 `D170` 零误伤）**：
   - 检索目录：`compiler/tests/spec_corpus/`、`compiler/tests/runtime/`、`compiler/tests/builtins/`、`benchmarks/`、`library/`、`formal/vectors/`
   - 口径：剥除 `//` 注释后检索含非 ASCII 字节（`[^\x00-\x7F]`）的双引号字符串字面量，并与 `\.len\(|\.slice\(|\.sub_string\(|\[[^\]]*\.\.|for\s+\w+\s+in` 交叉匹配
   - 实测结果：活跃测试、语料、基准与 `formal/vectors/` 命中仅限 `@safe("中文说明")` 理由串与 `test("中文测试名")` 描述串，**0 条活跃用例依赖旧 UTF-16/标量长度**（仅 `library/archive/v2.0_std/` 只读归档命中 3 处，不属活跃语料）。
3. **存量 `StrError` 历史旧变体名（`OutOfRange`/`InvalidSyntax`/`Overflow`）扫描**：
   - 检索目录：`compiler/tests/`、`formal/`
   - 正则：`StrError|OutOfRange|InvalidSyntax|InvalidUtf8`
   - 实测结果：全部 `OutOfRange` 均属 `CastError.OutOfRange`；`StrError` 在活跃测试中仅引用 `OutOfBounds`、`DynamicLiteralPoolDisabled`、`InvalidUtf8Boundary`，**0 处依赖 `jrt.ts` 历史手写旧变体名**。

---

### 0.2 改什么 / 不改什么

#### 改什么

1. **`@builtin(builtin_fn)` 开放 `ret_view = "static"` 与蓝图真值源更新**：
   - `compiler/src/frontend/rd_parser.ts:1804`：允许 `builtin_fn`/`method_meta` 使用 `ret_view = "static"`；
   - `compiler/src/sema/builtin_sync.ts`、`builtin_index.ts`、`builtins.ts`：扩展 `retView` 类型至 `"selfIn" | "selfPlace" | "static" | null`，并在 `builtin_sync.ts` 增补普通内建方法 `ret_view` 与宿主类别的一致性校验；
   - `library/builtin/string.jni`（方法文档表 + `jenny_decl`）：
     - `StrError` 增补 `InvalidUtf8 = "byte sequence is not valid UTF-8"`；
     - `String` 新增 `from_utf8`、`from_utf8_lossy`、`as_bytes`（`ret_view = "selfPlace"`）、`byte_at`（`requires 0 <= i && i < self.len()`）、`is_char_boundary`、`trim`（`ret_view = "selfPlace"`）、`starts_with`、`ends_with`、`contains`、`find`；
     - `str`（`ret_view = "selfIn"`）与 `literal`（`ret_view = "static"`）同步新增 `as_bytes`、`byte_at`、`is_char_boundary`、`trim`、`starts_with`、`ends_with`、`contains`、`find`；
   - `library/builtin/scalars.jni`（方法文档表 + `impl char`）：新增 `from_u32`、`len_utf8`、`encode_utf8`（`requires dst.len() >= self.len_utf8()`）、`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`；
   - `compiler/src/core/builtin_precond_hosts.ts` + `compiler/src/sema/builtin_sync.ts`：登记 `char` 规范宿主与 `slice_len_ge_self_utf8` 前置条件规则（仅限 `char` 宿主）；
   - 运行 `cd compiler && node src/jenny.ts builtin-sync` 与 `node src/jenny.ts attr-sync` 刷新生成物与 `next/10`。
2. **规范卷与台账同步**：
   - `docs/design/specs/core/01_types.md`（§1.3 `char` 编解码与 ASCII 谓词、§3 字符串 `as_bytes`/`byte_at`/`is_char_boundary`/`from_utf8*` 及 5 项高频零分配方法与 UTF-8 字节真值）；
   - `docs/design/specs/surface/03_stdlib_surface.md`（§4 同步字符串新增方法摘要）；
   - `docs/design/specs/next/09_attributes_registry.md`（§2 `@builtin` 参数说明补注 `builtin_fn` 的 `ret_view = "static"`）；
   - `docs/ledger/builtin_gaps.md`（`BG2` 改“已修，待验收线关闭”）、`docs/ledger/compiler.md`（`D170` 改“已修，待验收线关闭”）、`docs/ledger/builtin_inherent_impl.md`（`BI1` 轨迹追加第一层 9 项高频方法已落地）。
3. **所有权检查器（`compiler/src/verify/ownership_checker.ts`）**：
   - `callApply`（`:3509-3514`）支持 `rv === "static"` → `apply("static", -1, "ret")`；
   - `callApply` 命中 `(String | str | literal).as_bytes` 时，对其结果令牌统一施加 `this.markRo(t)`（同时完整保留原宿主根令牌使 `FrozenByView` 冻结生效）；
   - `FlowImpl` 增补可选只读边集 `retRo` / `destsRo`（保持 `ret`/`dests` 根形不变以兼容 `T54` 与 `.jnsum` v1），在 `checkRetView` / `absorbDest` 记录并在 `callApply` 透传 `!ro`，同时在 `checkOriginWritable` 对解析源类型为 `String`/`str`/`literal` 增加纵深拒绝（并完善 `!ro` 报错文案同时涵盖复合值视图字段与 `as_bytes()` 只读字节视图）。
4. **代码生成与参考执行（`gen.ts` / `jrt.ts` / `arena_rt.ts`）**：
   - `gen.ts` `forStmt` 全部 3 条非区间循环路径（`:3266` `arena`、`:3318` `gc`、`:3429` 普通）接入 UTF-8 解码游标步进（`rt.strNextChar`），确保多字节 `String`/`str`/`literal`/`arena str` 在 `for ch in s` 与 `for ch in s.iterate()`（含 `continue`/`break`）下精确产出码点；
   - `jrt.ts` + `arena_rt.ts` 按 §0.1.1 逐行表完成 UTF-8 字节坐标系切换、`StrError` 单真值派生、`from_utf8`（严格 RFC 3629，保留 BOM）、`from_utf8_lossy`（最大非法前缀替换 `U+FFFD`，保留 BOM）、`as_bytes`（带宿主资源/块 UAF/STALE_REF 追踪）、`byte_at`、`is_char_boundary`、5 项高频字符串方法及 7 项 `char` 方法实现。
5. **回归语料、运行期单测与清单**：
   - 新增静态语料（`E0106/`、`E0202/`、`E0207/`，一分支一文件）；
   - 扩充 `jrt_tests.ts`（G-37/D283 守卫 + `StrError` 真值码/文案 + UTF-8 边界 + `as_bytes` UAF/STALE_REF 探针）与 `exec_tests.ts`（多字节 `"你好"`/`"éa"`/`"🦀"`/`"é🦀a"` 全载体闭环、RFC 3629 畸形序列与 BOM、`char` 7 方法、5 项高频查询，全部正例内置 `jenny check` 零诊断校验）；
   - 同步更新 `docs/design/specs/tests/regression_catalog.md`。

#### 不改什么

- 不触碰 `swap` / `as_mut_slice` / `D335` / `D336`（`[N]T` 切片写回）/ `D337` / `SlotBuf` / `arena.jni` `slice_range` / `D338` 后半 / `D341`（归第 3 单 `Builtin-Prep-3`）；
- 不翻转 `P-37` 与 `P-36` 提案总状态（留第 3 单收口）；
- 不修改全局 `docs/tests/fuzz_seeds.json`（仅向本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 追加分配未用种子）；
- 不触碰 `jrt.ts:8305-8319` 既有未在 `string.jni` 声明的 `parse_int`/`parse_float` 历史预埋分支（除非核对线要求顺手删除，见请验收线确认项 #4）。

---

### 0.3 必做失败关闭防线清单（Fail-Closed Checklist）

按 AST 消费点与运行期边界系统清点（实施完毕后在 G4 日志逐号回填 `文件:行号`）：

| 编号 | AST 消费点 / 运行期入口 | 防线要求（未满足/未识别时必须拒绝，严禁静默放行） |
| :---: | :--- | :--- |
| **FC-1** | `rd_parser.ts` `@builtin(builtin_fn)` 与 `builtin_sync.ts` / `builtin_index.ts` `ret_view` 管线 | 仅放行 `"selfIn" \| "selfPlace" \| "static"`，其余非法字符串在解析与 `builtin-check` 直接报错；`View` 宿主禁标 `"selfPlace"`，拥有宿主禁标 `"selfIn"`；`BUILTIN_METHODS` 与 `BASE_BUILTIN_INDEX` 对 `literal.as_bytes`/`literal.trim` 均精确导出 `retView = "static"`。 |
| **FC-2** | `ownership_checker.ts` `as_bytes` `!ro` 全部本地写入消费点（赋值 `b[0] = v`、复合赋值 `b[0] += 1`、`mut` 实参 `f(mut b)` / `f(mut b[0])`、`mut self` 方法调用、`mut dyn` 擦除、`mut` 闭包捕获、内联 `s.as_bytes()[0] = v`） | `(String \| str \| literal).as_bytes()` 在 `callApply` 恒对结果令牌施加 `markRo`（`literal` 产出 `"static"` 天然不可写）；经 `b[0..n]` / `b.slice(...)` / `if`/`match`/`??` 分支合流 / `str` 转手（`s.as_str().as_bytes()`）均保持 `!ro`，上述全部 7 类写/可变借用 AST 消费点统一经 `placeWriteError` → `checkOriginWritable` 报 `E0106_IMMUTABLE_MUTATION`。 |
| **FC-3** | `ownership_checker.ts` `as_bytes` & `trim` 宿主冻结与逃逸消费点（`s.push_str` / `s.clear` / `drop s` / `own s` / `return` / 写入 `mut` 去向 / `gc` 路径） | `String.as_bytes()` 与 `String.trim()` 保留原 `Place(s)` 根令牌（`!ro` 对 `frozenHit`/`tokInfo`/`tokRootForm` 透明），`b`/`t` 存活期修改或销毁源 `String` 一律报 `E0202_VIEW_INVALIDATION`；临时串 `String.from_str(" a ").trim()` / `.as_bytes()` 逃逸报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`；经 `gc` 宿主 `g.s.as_bytes()` / `g.s.trim()` 报 `E0215`；`literal` `" a ".trim()` / `.as_bytes()` 产出 `Origin = {static}` 可自由返回且写元素仍报 `E0106`。 |
| **FC-4** | `ownership_checker.ts` 跨函数 `FlowImpl` 与 `FlowContract` 防 `!ro` 洗白（`fn(mut String) -> []u8`、`fn(str) -> []u8`、`fn(mut BoxWithString) -> []u8`、`fn(str, mut []u8)`） | `FlowImpl` 新增可选 `retRo`/`destsRo` 记录携带 `!ro` 的边（`ret`/`dests` 保持根形不变以兼容 `T54` 与 `.jnsum` v1），`callApply` 消费 `FlowImpl` 时对 `retRo`/`destsRo` 命中的边强制 `markRo`；`FlowContract` 因必含 `"static"` 天然不可写；`checkOriginWritable` 另对解析源类型为 `String`/`str`/`literal` 兜底拒写 `E0106`。 |
| **FC-5** | `core/builtin_precond_hosts.ts` + `sema/builtin_sync.ts` + `jrt.ts` 前置条件管线（`String`/`str`/`literal.byte_at` 与 `char.encode_utf8`） | `char` 登记进 `BUILTIN_PRECOND_HOST` / `NEXT10_HOST_TO_PRECOND_HOST` 并接入 `builtinHostOf`；`slice_len_ge_self_utf8` 仅对 `char` 宿主识别（其他宿主继续抛错失败关闭）；`builtinLenForPrecond` 对 `String`/`str`/`literal` 返回 UTF-8 字节长、对 `char` 返回 `1n..=4n`；越界或 `dst.len() < self.len_utf8()` 均经统一入口抛 `Fault("INDEX_OUT_OF_BOUNDS")`，实参非整数/非切片抛 `TypeConfusion`；`jrt_tests.ts` G-37 与 D283 全键守卫同步覆盖。 |
| **FC-6** | `jrt.ts` `StrError` 单一真值源派生 | `jrt.ts` 严禁手写 `StrError` 变体表，强制从 `BUILTIN_ERRORS_ALL` 派生全部变体与声明文案并登记 `errorCodeNames = "builtin.StrError"`；`StrError.InvalidUtf8` / `InvalidUtf8Boundary` / `OutOfBounds` / `DynamicLiteralPoolDisabled` 的 `error_code()`、`declared_message()`、`variant_name()` 与 `next/10` 表 2 100% 一致。 |
| **FC-7** | `jrt.ts` `String.from_utf8` / `from_utf8_lossy` 严格 RFC 3629 与 BOM 守恒 | 非 `[]u8` 切片或非整型元素直接抛 `TypeConfusion`，悬垂切片抛 `UAF`/`STALE_REF`；`from_utf8` 显式拒绝全部过长编码（`[0xC0, 0x80]`、`[0xE0, 0x80, 0x80]`、`[0xF0, 0x80, 0x80, 0x80]`）、UTF-16 代理项（`[0xED, 0xA0, 0x80]`..`[0xED, 0xBF, 0xBF]`）、超范围（`> 0x10FFFF`）、截断尾部与孤立续字节并返回 `err(StrError.InvalidUtf8)`；`from_utf8` 与 `from_utf8_lossy` 均完整保留前导 BOM `[0xEF, 0xBB, 0xBF]`（绝不吞字节破坏 `result.len() == bytes.len()`）；`from_utf8_lossy` 按 WHATWG/RFC 3629 最大非法子序列各替换单个 `U+FFFD`。 |
| **FC-8** | `jrt.ts` + `arena_rt.ts` UTF-8 字节坐标系与边界校验闭环（`D170` 全 6 触点） | `String`/`str`/`literal`/`ArenaStr` 的 `len()`、`as_bytes().len()`、`builtinLenForPrecond` 全部恒等于 UTF-8 字节数；区间切片 `s[lo..hi]`（含 `ArenaStr`）越界或任一端点落在续字节（`(b & 0xC0) == 0x80`）一律抛可恢复故障 `INDEX_OUT_OF_BOUNDS`；`slice`/`sub_string` 越界返 `err(StrError.OutOfBounds)`、非码点边界返 `err(StrError.InvalidUtf8Boundary)`；`is_char_boundary(i)` 对 `i < 0 \|\| i > len` 返 `false` 且永不故障；`as_bytes()`/`trim()`/`slice()` 均保留原 `sb`/`arenaChunk` 存活追踪，宿主释放后访问必抛 `UAF`/`STALE_REF`。 |
| **FC-9** | `gen.ts` `forStmt` 全部 3 条非区间循环路径与 `jrt.ts` `strNextChar` | `@safe` `for ch in arena_str`（`:3266`）、经 `gc` 路径 `for ch in g.s`（`:3318`）与普通 `for ch in s` / `for ch in s.iterate()`（`:3429`）三处统一按 UTF-8 字节游标调用 `rt.strNextChar` 逐码点解码并在进入循环体前推进 `$i = step.next`（保证 `continue`/`break` 与多字节 Emoji `"é🦀a"` 100% 准确无越界）；非法非边界游标直接抛内部错误/故障失败关闭。 |
| **FC-10** | `jrt.ts` `char` 7 项方法边界与安全写回 | `char.from_u32` 对代理项 `0xD800..=0xDFFF` 与 `> 0x10FFFF` 返 `null`（永不构造非法 `char`）；`char.encode_utf8` 经 `this.lwrite(this.elemLoc(dst, BigInt(k), site), ...)` 写回（自动覆盖 `viewCells` 存活、`rcheck` `writeGate`、`arenaSliceMut` 写检与 `cell.gen++`）；`is_ascii*` 严格按 ASCII 码点范围判定（非 ASCII 字符恒返 `false`）。 |

---

### 0.4 探针、测试维度与撤回变异规划

1. **静态语料（`compiler/tests/spec_corpus/`，一分支一文件）**：
   - **`E0106/` 新增反例与正例**：
     - `String.as_bytes()` 经 `b[0] = 65` 写元素报 `E0106`；
     - `String.as_bytes()` 经 `f(mut b)` 可变出借报 `E0106`；
     - `str.as_bytes()` / `literal.as_bytes()` 写入或 `mut` 传参报 `E0106`；
     - 跨函数包装 `fn f(mut s: String) -> []u8 { return s.as_bytes() }` 与 `fn g(s: str) -> []u8 { return s.as_bytes() }` 后写入报 `E0106`（锁死 `FC-4`）；
     - 近邻正例：只读 `s.as_bytes()` 读元素、切片、传只读 `[]u8` 形参及 `Vec<u8>.extend_from_slice(s.as_bytes())` 0 诊断。
   - **`E0202/` 新增反例**：
     - `var s: String = ...; val b: []u8 = s.as_bytes(); s.push_str("x")`（及 `s.clear()`）在 `b` 存活期修改源串报 `E0202`；
     - `var s: String = ...; val t: str = s.trim(); s.push_str("x")` 报 `E0202`。
   - **`E0207/` 新增反例与正例**：
     - 反例：`return String.from_str(" hi ").trim()` 与 `return String.from_str("hi").as_bytes()` 报 `E0207`；
     - 正例：`return " hi ".trim()` 与 `return "hi".as_bytes()`（`literal` `ret_view = "static"`）0 诊断通过。
2. **运行期与端到端执行单测（`exec_tests.ts` / `jrt_tests.ts`，全部正例内置 `jenny check` 零诊断前置校验）**：
   - **四载体多字节 UTF-8 闭环**（`"你好"` 6B、`"éa"` 3B、`"🦀"` 4B、`"é🦀a"` 7B × `String` / `str` / `literal` / `ArenaStr`）：
     - 断言 `.len()` == `.as_bytes().len()` == `ArenaStr.len()`；
     - `"🦀"[0..4]` 通过，`"🦀"[0..1]` / `"éa"[0..1]` / `ArenaStr` 非边界切分均抛 `INDEX_OUT_OF_BOUNDS`；
     - `s.slice(0, 1)` / `s.sub_string(0, 1)` 在非码点边界返回 `err(StrError.InvalidUtf8Boundary)`，越界返回 `err(StrError.OutOfBounds)`；
     - `is_char_boundary` 覆盖负下标、超界、`0`、码点首字节、续字节与 `len()`（全不故障）；
     - `byte_at` 覆盖多字节首/续字节读值与负下标/超界抛 `INDEX_OUT_OF_BOUNDS`；
     - `for ch in "é🦀a"`、`for ch in s.iterate()`、`@safe for ch in arena_str` 与 `for ch in g.s`（含 `continue`/`break`）精确迭代 3 次并断言产出 `['é', '🦀', 'a']`。
   - **RFC 3629 `from_utf8` / `from_utf8_lossy` 与 BOM**：
     - 合法 ASCII / 多字节 / 4B Emoji / 空切片 / 前导 BOM `[0xEF, 0xBB, 0xBF, 0x41]`（断言 `result.len() == 4`）；
     - 非法序列：超长 2B `[0xC0, 0x80]`、超长 3B `[0xE0, 0x80, 0x80]`、超长 4B `[0xF0, 0x80, 0x80, 0x80]`、代理项 `[0xED, 0xA0, 0x80]` & `[0xED, 0xBF, 0xBF]`、超 `U+10FFFF` `[0xF4, 0x90, 0x80, 0x80]`、截断尾部 `[0xF0, 0x9F, 0xA6]`、孤立续字节 `[0x80]` 均返 `err(StrError.InvalidUtf8)`；
     - `from_utf8_lossy` 覆盖最大非法前缀合并替换单个 `U+FFFD`（如 `[0xF0, 0x9F, 0x41]` → `"\uFFFDA"`）与保留 BOM。
   - **5 项高频字符串方法**：
     - `trim`（ASCII 空白 `0x09..=0x0D`/`0x20` 剥离、非 ASCII 空白 U+00A0/U+3000 保留、多字节内容保真、源串 `String` 释放后 `as_bytes`/`trim` 视图在 `jrt` 仍可检 `UAF`/`STALE_REF`）；
     - `starts_with` / `ends_with` / `contains`（含空模式与多字节）；
     - `find`（多字节串 `"é🦀abc"` 查 `"a"` 返回 `6` 且可直接作 `s[idx..]` 切片得 `"abc"`；空模式 `""` 返回 `0`；未命中返回 `null`）。
   - **7 项 `char` 方法**：
     - `char.from_u32`（`0`、`0xD7FF`、`0xE000`、`0x10FFFF` 合法；`0xD800`、`0xDFFF`、`0x110000` 返 `null`）；
     - `len_utf8` & `encode_utf8`（1B `'A'`、2B `'é'`、3B `'中'`、4B `'🦀'` 写入 `Vec<u8>.as_slice()` / `new stack [4]u8` 并往返 `String.from_utf8`；缓冲长度不足抛 `INDEX_OUT_OF_BOUNDS`）；
     - `is_ascii` / `is_ascii_digit` / `is_ascii_alphabetic` / `is_ascii_whitespace`（含边界字符 `'/'`/`'0'`/`'9'`/`':'`、`'A'`/`'Z'`/`'a'`/`'z'`、`0x09`/`0x0A`/`0x0B`/`0x0C`/`0x0D`/`0x20`、`'é'`/`'\u{00A0}'`）。
   - **`jrt_tests.ts` 守卫同步**：
     - G-37 守卫新增 `"String.byte_at"`、`"str.byte_at"`、`"literal.byte_at"`、`"char.encode_utf8"` 探针；
     - D283 守卫新增 `"char"` 宿主样例；
     - `StrError` 4 变体 `declared_message()` / `variant_name()` / `error_code()` 单真值核对；`as_bytes()` 在宿主 `clear()` 后读抛 `STALE_REF`、`arena` 销毁后读抛 `UAF`。
3. **4 刀撤回变异（G4 在导出副本上执行，每刀必红并记录输出行）**：
   - **M1**：去掉 `ownership_checker.ts` 对 `as_bytes` 的 `!ro` 标记 → `var s: String = ...; var b = s.as_bytes(); b[0] = 65` 语料漏报 `E0106` 变红；
   - **M2**：回退 `gen.ts` `forStmt` 的字符串 UTF-8 解码游标修改 → `for ch in "é🦀a"` 单测越界崩溃变红；
   - **M3**：放宽 `jrt.ts` `decodeUtf8Strict` 允许 UTF-16 代理项字节序列 `[0xED, 0xA0, 0x80]` → RFC 3629 负例变红；
   - **M4**：回退 `arena_rt.ts` `ArenaStr.len` 至 JS UTF-16 `.length` → 多字节 `ArenaStr` 长度单测变红。
4. **本批次 Fuzz 种子规划**：
   - 本批次号段 `[598707000, 598708000)`，已有分配 `598707000`～`598707002`（均属 `Builtin-Prep-1`）；已核查全局 `docs/tests/fuzz_seeds.json` 与本批次表均不含 **`598707003`**；
   - 实施阶段向 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 末尾追加分配 **`598707003`**（`task_id: "T-20261202-builtin-prep-2"`, `phase: "IMPLEMENTING"`），跑 `node tools/fuzz.ts --n 3000 --seed 598707003 --show 0`，要求健全性缺陷 `0 / 0`（严禁改全局 `docs/tests/fuzz_seeds.json`）。

---

### 0.5 影响面预测（`impact-predict`）

经全仓存量 `.jn`/`.jni` 语料扫描（§0.1.2），新增方法名与存量 `E0339` 0 碰撞，存量语料与 `E42` 向量对 `D170` UTF-8 字节口径与 `StrError` 派生 0 冲突，预计对全仓既有存量语料 0 变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`trim(self) -> str` 与 `char.is_ascii_whitespace(self) -> bool` 对 `0x0B`（VT `\v`）的口径**：
   - 依据：交接单 §"用户已定" #2 与 `docs/ledger/builtin_inherent_impl.md` §4.3 明确写 `trim` 剥离首尾 ASCII 空白 `0x09..=0x0D` 与 `0x20`（包含 `0x0B`），而 `char.is_ascii_whitespace` 明确写 `{0x09, 0x0A, 0x0C, 0x0D, 0x20}`（对齐 Rust `char::is_ascii_whitespace`，不含 `0x0B`）。
   - 拟议口径：严格按交接单与 `BI1` §4.3 字面分别实现（`trim` 剥 `0x09..=0x0D | 0x20`，`char.is_ascii_whitespace` 判 `0x09 | 0x0A | 0x0C | 0x0D | 0x20`），并在单测显式覆测 `0x0B`；若核对线希望 `trim` 也对齐 Rust `trim_ascii`（排除 `0x0B`），请在 `step0_notes` 明确。
2. **跨函数 `FlowImpl` 透传 `as_bytes()` `!ro` 标记的工程载体（`FC-4`）**：
   - 依据：交接单 §"用户已定" #1 与 `P-37 v2` §3.2 要求 `as_bytes()` 死守 UTF-8 不可写不变式；实时扫描发现 `ownership_checker.ts:2464`/`2222` 写 `curImpl.ret`/`curImpl.dests` 时经 `tokRootForm` 剥离了 `!ro`，且 `flow_summary_tests.ts:1434`（`T54`）显式断言 `FlowImpl.ret` 为剥离 `!ro` 后的 `"in:self"`。
   - 拟议口径：在 `FlowImpl` 上附可选只读边集 `retRo?: Set<string>` / `destsRo?: Map<string, Set<string>>`（`ret`/`dests` 保持根形零破坏 `T54` 与 `.jnsum` v1，经 `sema/check.ts` `externalImpls` 天然跨模块透传），并在 `checkOriginWritable` 同步增加根/字段解析类型为 `String`/`str`/`literal` 的纵深拒绝。
3. **`char.encode_utf8` 的 `requires dst.len() >= self.len_utf8()` 接入 `BUILTIN_PRECONDITIONS` 单一前置管线（`FC-5`）**：
   - 依据：`builtin_sync.ts:749-813` 与 `jrt_tests.ts:2441`/`2560`（G-37 / D283 失败关闭守卫）强制所有带 `requires` 的内建方法均须登记宿主并分类入 `BUILTIN_PRECONDITIONS`。
   - 拟议口径：在 `core/builtin_precond_hosts.ts` 增登记 `char` 宿主、在 `builtin_sync.ts` 新增仅限 `char` 宿主的 `slice_len_ge_self_utf8` 规则（故障码 `INDEX_OUT_OF_BOUNDS`），并同步更新 `jrt_tests.ts` G-37 / D283 全键守卫。
4. **`jrt.ts:8305-8319` 历史未声明预埋分支（`parse_int`/`parse_float`）处置**：
   - 依据：`P-37` 附录 C.2 #2 仅要求将 `jrt.ts:1225-1230` `StrError` 变体表改为从 `BUILTIN_ERRORS_ALL` 派生；`:8305-8319` 的 `parse_int`/`parse_float` 未在 `string.jni` 声明且全仓 0 测试引用。
   - 拟议口径：按最小改动暂保留 `:8305-8319` 不扩大范围（仅改 `:1225-1230` 为从 `BUILTIN_ERRORS_ALL` 派生），请核对线确认是否保持不动或一并删除。

---

## 需留意事项（告知）

1. **跨函数 `FlowImpl` `!ro` 透传缺口纳入 `FC-4`**：第 0 步系统清点 `ownership_checker.ts` 消费点时发现 `curImpl.ret`/`dests` 经 `tokRootForm` 剥离了 `!ro`，若不补透传，包装函数 `fn f(mut s: String) -> []u8 { return s.as_bytes() }` 会洗白 `!ro`；已纳入 `FC-4`（在 `FlowImpl` 附 `retRo`/`destsRo` 透传并保留 `ret`/`dests` 根形以兼容 `T54`）。
2. **`gen.ts` `forStmt` 存在 3 条非区间循环路径**：除普通路径（`:3429`）外，还有 `@safe` `arena` 路径（`:3266`）与经 `gc` 路径（`:3318`），3 条路径均存在 `rt.len` 与 `rt.index` 耦合，实施时将一并升级为 UTF-8 解码游标步进并保证 `continue` 前推进游标。
3. **`jrt.ts` 存量预埋字符串方法存在多处隐蔽偏差**：预埋的 `find`（误用 UTF-16 `indexOf`）、`trim`（误用 Unicode `.trim()` 且构造脱钩 `litStr` 丢失 `sb`/`arenaChunk` 存活追踪）、`slice`/`sub_string`（未查 UTF-8 边界且按 UTF-16 切分）以及 `decodeUtf8Bytes`（默认 `TextDecoder` 未设 `ignoreBOM: true` 会吞掉前导 `U+FEFF` 破坏 `ensures result.len() == bytes.len()`）均将在实施阶段彻底重写对齐规范。
4. **`char.encode_utf8` 可变字节切片载体边界**：因定长数组 `[N]u8` 切片写回缺陷 [`D336`](../../ledger/compiler.md#d336) 归第 3 单 `Builtin-Prep-3` 修复，本单 `char.encode_utf8` 的执行单测以 `Vec<u8>.as_slice()` 与 `new stack [N]u8` 作为可变 `[]u8` 载体。
5. **本批次 Fuzz 种子规划**：拟于实施阶段向 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 追加分配首个未用种子 `598707003`（已与全局 `docs/tests/fuzz_seeds.json` 及本批次既有 `598707000`～`598707002` 去重）。

---

## 流程摩擦

无。
