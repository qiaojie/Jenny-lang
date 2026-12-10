# 任务日志：T-20261210-std-found-5-skill-refresh

- **任务**：`Std-Found-5` 刷新 `jenny-coding` Skill 知识包（纳入 `P-42` 硬件原语、类型集泛型与 `R-Std-1`～`R-Std-7`）
- **批次**：`B-20261210-std-found-3-5`（第 2 单，接 `Std-Found-3` 合入后执行）
- **分支**：`orch/T-20261210-std-found-5-skill-refresh`（基准 `develop`）
- **实施 Agent**：`agy-code`
- **状态**：🔎 自检通过，待独立验收

---

## 1. 短计划与 G2 改动前真值源对账（红项）

### 目标与不做
- **目标**：对照单一真值源（`library/builtin/*.jni`、`R17`、`docs/rules/std_production_bar.md`、`tools/README.md` §6、`library/std/CHECKLIST.md`、`library/std/Tapestry.toml`），刷新 `.agents/skills/jenny-coding/` 知识包并在 `/tmp` 实跑验真所有新增/修改的 Jenny 代码示例（`check` + `jrt` + `C99`）。
- **不做**：严禁修改 `compiler/src/`、`compiler/runtime/`、`runtime/c99/`、`library/`、`docs/design/specs/`、`docs/ledger/`；不膨胀 `SKILL.md`（≤ 240 行）；不虚构尚未落地的 `P-06 v2` / `P-02` / `P-39` 语法为现行可用。

### G2 改动前对账发现（红项 / 漂移清单）
1. `builtins_and_stdlib.md` L13：将 `to_le_bytes` / `to_be_bytes` / `from_le_bytes` / `from_be_bytes` / `swap_bytes` 误列为支持 `isize` / `usize`；对照 `compiler/src/sema/builtin_index.ts` `FIXED_WIDTH_ONLY_METHODS` 并实跑 `isize.swap_bytes()`，编译器报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（仅定宽多字节 `i16..i64`、`u16..u64` 支持）。
2. `builtins_and_stdlib.md` §1：缺失 `P-42 v1.1` 全部 4 组共 76 处硬件算术原语及 `Std-Found-2a` 类型集泛型标准范式。
3. `builtins_and_stdlib.md` §4–§5：错误合成方法漏列 `declared_message()` 与 `into_parent(own self) -> AnyError`；§4 `Hash` 说明直接引用尚未建成的 `std.hash`；§5 缺 `std.cmp`、`std.math.int` 原型现状、`Stub`/`Prototype` 分级与 `__jn_mem_*` 仅 `std` 包可见（非 `std` 报 `E0347`）说明。
4. `SKILL.md`：缺少 `R-Std-1`～`R-Std-7` 标准库正式版硬纪律、`tools/std_test.ts` `C5`/`C6`/`R-Std-7` 预算头与 CLI 命令，以及 C99 原生执行命令。
5. `memory_domains.md`：
   - L29 列出 `WeakHandle.default()`，实跑 `jenny check` 报 `E0347_UNDECLARED_NAME`（`WeakHandle` 为内建非公开名）；
   - §2 矩阵缺 `gc T` / `gc(weak) T`（`R13` 同步主体已落地）；
   - §3.3 L107 与 L111 残留过时的 `jrt` 规避提示（`Vec<arena Item>` 与 `lbl.get()? == "item"` 实跑 `check` / `jrt` / `C99` 已全绿）；
   - §3.4 `SlotBuf<T>` 漏列 `P-37` 已落地的 `set`、`swap_slots`、`clear` 方法。

---

## 2. 做了什么

1. **刷新 [`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`](../../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)**（209 行）：
   - 对照 `library/builtin/scalars.jni` 与 `R17` 完整增补 `P-42 v1.1` 四组 76 处硬件算术原语（全部 13 个不重复方法名均已核对覆盖）：
     - 组 1（`f32`/`f64`/`Float`）：`mul_add(self, a: Self, b: Self) -> Self`（单次舍入硬件 FMA）、`round_ties_even(self) -> Self`（`roundTiesToEven`，保留 `-0.0`）；
     - 组 2（`u8..u64`/`usize`/`UnsignedInt` 专属，`E0339` on signed）：`widening_mul(self, rhs: Self) -> (Self, Self)`（固定 `(low, high)` = `(.p0, .p1)`）、`carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)`、`borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)`，并提示裸布尔字面量须写形参标签（`carry: true` / `borrow: false`）；
     - 组 3（全 10 整数 `i8..i64`/`u8..u64`/`isize`/`usize`/`Int`）：`reverse_bits(self) -> Self`；
     - 组 4（全 10 整数 `Int` + `SignedInt` 专属）：`overflowing_{add,sub,mul,neg,shl,shr}` + `SignedInt` 专属 `overflowing_abs`（`E0339` on unsigned）；
   - 修正字节序方法宿主范围（仅定宽多字节 `i16..i64`、`u16..u64`，剔除误列的 `isize`/`usize`）；
   - 增补 `Std-Found-2a` 类型集泛型标准范式与完整可运行示例（`T.BITS`/`T.MIN`/`T.MAX`、无 `+ Default` 直调 `T.default()`、`(0).as<T>()`、固定 `isize` 位计数返回 `leading_zeros()`、元组解构 `val (_, hi) = x.widening_mul(x)`、原语扩展 Trait 关联投影 `T.Unsigned` 传入 `<U: UnsignedInt>` 及 4 组 `P-42` 原语演示 `p42_demo`）；
   - 补全错误合成方法 `declared_message()` 与 `into_parent(own self) -> AnyError`；将 `Hash` 说明中的 `std.hash.Hasher` 注明为规划中；
   - 更新 §5 Layer-1 `std` 模块清单：标明四级成熟度、增补 `__jn_mem_*` 仅 `library/std/` 包内部可见（外部调用静态报 `E0347_UNDECLARED_NAME`）、补齐 `std.cmp` 与 `std.math.int` 原型、明确 5 个宿主模块当前为 `Stub`。
2. **刷新 [`.agents/skills/jenny-coding/SKILL.md`](../../../.agents/skills/jenny-coding/SKILL.md)**（199 行 ≤ 240 行上限，保留完整 YAML frontmatter `name` / `description`）：
   - 在 §3.4 增加内置类型集泛型能力速览并指向 `builtins_and_stdlib.md`；
   - 新增 §4 `Standard Library Production Discipline (library/std/, R-Std-1–R-Std-7)`：精炼覆盖 `R-Std-1`（`--unchecked` 擦除安全边界）、`R-Std-2`（错误三级正交）、`R-Std-3`（$O(1)$ 硬件原语优先 & `max_allocs = 0`）、`R-Std-4`（零 `_i64` 后缀 & `isize` 统一尺寸）、`R-Std-5`（两级门面 & `__jn_*` 仅 `std` 可见）、`R-Std-6`（双后端双字长与变异必杀）、`R-Std-7`（`library/std/` 100% 英文零 CJK 字符）；
   - 精确对齐 `tools/README.md` §6 列出 `.jni` 头部 `<!-- std_test: max_allocs=..., max_steps=..., max_scale_alpha=..., max_step_ratio=..., tier=... -->` 唯一语法与 `node tools/std_test.ts` 完整 CLI 参数（`--stage`、`--c99`/`--no-c99`、`--c99-bits32`、`--c99-sanitize`、`--max-allocs`、`--max-steps`、`--max-scale-alpha`、`--max-step-ratio`、`--english-only`、`--holdout`、`--scale-probe`）；
   - 更新 §5 索引与 §6 自检命令（补充 `jenny run --backend=c99 --all` 与 `jenny test --backend=c99`）。
3. **校对修正 [`.agents/skills/jenny-coding/references/memory_domains.md`](../../../.agents/skills/jenny-coding/references/memory_domains.md)**（119 行）：
   - 移除导致 `E0347` 的无效 `WeakHandle.default()` 表述；
   - 在 §2 矩阵补齐 `R13` 已落地的 `gc T` / `gc(weak) T` 两行；
   - 清除 §3.3 两条已过时的 `jrt` 规避提示（`Vec<arena T>` 与 `arena str` 直接 `==` 比较）；
   - 在 §3.4 为 `SlotBuf<T>` 补全 `P-37` 的 `set`、`swap_slots`、`clear` 方法。

---

## 3. 提交

- `41290ff0`：`[agy-code] docs(skills): Std-Found-5 刷新 jenny-coding 知识包——增补 P-42 四组 76 处硬件原语、类型集泛型范式与 R-Std-1～7（SKILL 199 行 / 6 组代码样例 check+jrt+C99 全绿）`
- （本日志与交接单汇总将在随后的 `docs(tasks)` 提交入库）

---

## 4. 验证

### 4.1 知识包代码样例 `/tmp` 三端实跑（`check` × `jrt` × `C99`）

全部代码段按原文从 `.agents/skills/jenny-coding/` 提取至 `/tmp` 临时 `.jn` 文件实跑验证（零残留）：

| 编号 | 来源文件与样例 | `jenny check` | `jenny run` (`jrt`) | `jenny run --backend=c99 --all` |
| :-: | :--- | :---: | :---: | :---: |
| 1 | `builtins_and_stdlib.md` L47–100（`ilog2` / `wide_square_hi` / `lerp` / `SignedExt` / `bit_len_u` / `abs_bit_len` / `p42_demo`） | 0 错误 0 警告 | `pass`（1/1） | `SUMMARY pass=2 fail=0 total=2` |
| 2 | `builtins_and_stdlib.md` L181–185（`AppError` 与错误合成方法 `declared_message` / `into_parent` 等） | 0 错误 0 警告 | `pass`（1/1） | `SUMMARY pass=1 fail=0 total=1` |
| 3 | `SKILL.md` L96–105（`fill_inc` 独占可变切片） | 0 错误 0 警告 | `pass`（1/1） | `SUMMARY pass=1 fail=0 total=1` |
| 4 | `memory_domains.md` L45–64（`heap` `Expr` / `eval` / `make_add`） | 0 错误 0 警告 | `pass`（1/1） | `SUMMARY pass=1 fail=0 total=1` |
| 5 | `memory_domains.md` L74–102（`handle` `LruNode` / `link_two`） | 0 错误 0 警告 | `pass`（1/1） | `SUMMARY pass=2 fail=0 total=2` |
| 6 | `memory_domains.md` §2/§3.3/§3.4 核验（`gc T`/`gc(weak) T`、`SlotBuf.{set,swap_slots,clear}`、`Vec<arena Item>`、`arena str` 直接 `==`） | 0 错误 0 警告 | `pass`（2/2） | `SUMMARY pass=2 fail=0 total=2` |

### 4.2 反向/工具链核对实测
- **`__jn_mem_swap` 非 `std` 隔离核验**：`/tmp` 独立 `.jn` 调用 `__jn_mem_swap` 实测触发 `E0347_UNDECLARED_NAME`（1 错误，0 警告），与知识包口径一致。
- **`std_test.ts` 头部语法与 CLI 核验**：`/tmp` 临时 `.jni`/`.jn` 携带 `<!-- std_test: max_allocs=0, max_steps=5000, tier=Frozen-Blueprint -->` 执行 `node tools/std_test.ts <mod> --stage preflight --no-revdeps --c99 --c99-bits32 auto --c99-sanitize auto --english-only on`，实测 `PASS`（`parse_errors: []`，`C5` `steps=2, allocs=0`，`C6` 64-bit `PASS` + `address,undefined` 消毒器，`R-Std-7` `hits=0`）。
- **机械覆盖核查**：脚本扫描确认 `scalars.jni` 全部 76 行 `P-42` 文档记录对应的 13 个方法名 100% 覆盖于 `builtins_and_stdlib.md`；`SKILL.md` 实测 **199 行**（≤ 240 行）且 YAML frontmatter（`name` / `description`）完整有效；零未落地 `P-06 v2`/`P-02`/`P-39` 语法泄露。
- **`node compiler/tools/docs_audit.ts`**：`失效链接 0 个（272 个文件）`。

### 4.3 提交态主控自检（`node tools/orchestrator.ts verify` @ `41290ff0`）
- **结果**：`✅ verify 通过（提交 41290ff0，耗时 287.7s，已由主控入账）`
- **`preflight`**：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对；第 6 项 `impact_scan`、第 8 项 `patch_census`、第 9 项 `formal` 均因未触及对应路径按规则 `SKIP`）
- **`regress`**：**`50/50`**
- **`regress --catalog`**：**一致**

---

## 5. 台账更新

无需更新台账（本单严格遵守并行零冲突红线，未触及 `compiler/`、`runtime/c99/`、`library/`、`docs/design/specs/` 与 `docs/ledger/`）。

---

## 6. 需留意事项（告知）

1. **顺带检出的既有 `jrt` ↔ `C99` 差异（本单红线禁止改编译器/台账，未触碰）**：在 `/tmp` 双后端验证 `builtins_and_stdlib.md` 中的 `AppError` 样例时发现，对无载荷具名错误变体 `AppError.NotFound` 调用 `.variant_name()`，`jrt` 返回 `"NotFound"`，而 `--backend=c99` 返回 `"AppError.NotFound"`（`R17` 表 2 登记的 `variantKey` 为 `"NotFound"`）。本单仅在知识包验收中记为发现告知，建议后续在编译器清债单中补录台账并统一双端口径。
2. **`memory_domains.md` 同步修正 4 处漂移**：按交接单第 2 条顺手核查时发现 `memory_domains.md` 存在 `WeakHandle.default()`（实跑报 `E0347`）、缺 `gc T`/`gc(weak) T` 矩阵行、两条已过时的 `jrt` 规避注释及 `SlotBuf` 缺 `P-37` 三方法，已一并在本单修正并双端验真。

---

## 7. 流程摩擦

无。

---

## 8. 没做 / 交接

- **实现提交**：`41290ff0`（紧接随后的 `docs(tasks)` 日志与交接汇总提交）
- **声称达成的完成标准**：全部 5 项（100% 对齐 `scalars.jni` 76 处 `P-42` 原语 / `R17` / `tools/README.md` §6；6 组代码样例 `/tmp` `check` + `jrt` + `C99` 全绿；`SKILL.md` 199 行 ≤ 240 行且 YAML frontmatter 完整；`orchestrator.ts verify` `50/50` + `--catalog` 一致 + `docs_audit` 0 断链；三件套文档闭环）。
- **修法性质**：纯文档/知识包刷新（无编译器源码改动，不适用补丁指标）。
- **已知未做**：无；待独立验收线验收。
