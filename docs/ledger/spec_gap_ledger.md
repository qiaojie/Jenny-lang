# 规范缺口台账（现行）

> **定位：** 本文件只记录**当前仍待裁定或待落地**的语言规范缺口、跨卷冲突与规范-编译器口径差（`G-xx`）。已回填、已验收或已关闭的条目见 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)。v2.0 推演缺陷见[缺陷销项台账](../design/specs/tests/defect_ledger.md)，不在此重复。
> **编号规则：** `G-xx` 在本文件与归档文件间统一连号，经 `node tools/ledger_seq.ts alloc G <数量> --task <TaskID>` 向远端孤儿分支 `origin/meta/ledger-seq` 原子取号；验收线在只读导出副本里填占位号 `G_NEW_1`（锚点 `#g_new_1`）。台账编号 `G-xx` 与历史计划 §7 的 G1 / G2（GC 实现路线）无关。
> **结构约定（与 `compiler.md` 统一卡片模式，2026-12-07 起）：**
> 1. **总览表（`## 总览`）**：按编号顺序排列，每条严格一行（7 列：`ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 / 下一步`），`ID` 链向下方详情卡片（`[#g-xx]`）。
> 2. **条目详情（`## 条目详情`）**：每条一张自包含 `### G-xx` 卡片，承载来源、类别、触及卷、缺口、待论证要点与**状态轨迹**。
> 3. **状态轨迹只追加（`tools/preflight.ts` 第 7 项守卫）**：卡片内 `- **状态轨迹**：` 下的既有历史行严禁删除或改写；推进状态时刷新总览行并在轨迹末尾追加新子项。总览表与条目详情编号须一一对应。
> 4. **归档方式**：条目回填并验收/关闭后，按 [归档 SOP](../rules/archive_sop.md) §4 将总览行与整张 `### G-xx` 卡片一并剪切并按编号顺序归并到 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)（状态轨迹原样保留）。
> 5. **状态短标签口径**：`待裁定` / `待落地` / `部分回填` / `暂行` / `已拍板` / `已回填` / `已验收` / `已关闭`。

## 总览

| ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 / 下一步 |
| :-- | :-- | :-- | :-- | :-- | :-: | :-- |
| [**G-60**](#g-60) | 类型集约束（`SignedInt`、`UnsignedInt`、`Int`）缺少固有/内建关联类型投影（如 `Self.Unsigned`、`Self.Bytes`），导致跨符号/跨宽度标量方法（`unsigned_abs`、`to_le_bytes`）在类型集泛型下因候选返回类型不一致报 `E0345` | 2026-12-08 `Orch-Std-4` Pilot `std.math.int` 泛型化评估（`ledger_seq.ts alloc G 1` 领号） | 表达力缺口 / 特性待评估 | R03 §1.1 & §2、R14、R17（`scalars.jni`） | 已拍板 | 2026-12-12 拍板选 **A**：零文法/编译器改动（不引入固有 `impl` 关联类型、不让 `const fn` 算类型），跨符号/跨位宽泛型统一使用现行已打通的 Trait 关联类型 + 约束别名（`D421` 已于 `Std-Found-2a` 验收关闭），按需在批次 S1 `std.math` 或 `scalars.jni` 落地 |
| [**G-61**](#g-61) | `R01` 要求裸布尔字面量实参（`true` / `false`）必须写形参名标签，但没有登记对应诊断码，编译器对用户函数、方法与内建方法（如 `u8 { 1 }.carrying_add(u8 { 2 }, true)`）一律零诊断放行 | `T-20261210-std-found-5-skill-refresh` 独立验收留出探针 `H02_negative/n5_carry_unlabeled.jn`（[`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)），merge-base `2b1631b4` 基线相同 | 规范-编译器口径差 | R01 §1（第 32 行）、R15 | 已拍板 | 2026-12-12 拍板选 **B**：`R01` 降为风格建议（保留 Skill 推荐、未来交 lint），待随后续规范同步单更新 `R01` 后关闭 |
| [**G-62**](#g-62) | `RT-Vol.1 §2.3` 规定 `StringBuf.into_string` 在 `len > 0` 时原地冻结、不看 `cap`；而 `§2.2` 的 `__jn_str_release` 按 `8 + byte_len` 释放。`cap > len` 时分配与释放尺寸不一致，`--rt-audit=alloc` 下会 `abort` | `T-20261211-p06v2-p23b-proposals-review` 对 `P-06 v2` 的独立红队评审 B-2（`ledger_seq.ts alloc G 1` 领号） | 跨卷冲突（运行期专卷内部） | RT-Vol.1 §2.2–§2.3 | 已验收 | 按 `P06-Q11 = A` 修订：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（`3dc250d92`/`901c9ef32`）已同批修订 `RT-Vol.1 §2.3` 并实现 `cap > len` 强制收缩冻结与 `JENNY_RT_AUDIT_ALLOC=1` 验证，自检通过，待独立验收 |
| [**G-63**](#g-63) | 泛型可空目标 `impl<T: Tr> Tr for T?`：`R03 §1.5 IT-1(d)` 只禁裸形参 `T`，未提 `T?`；编译器把内层为裸形参的 `T?` 按裸形参报 `E0516`，而 `E0516` 修复建议又把“可空”列为合法目标。规范未表态是否开放把用户 trait 提升到可空类型 | `T-20261211-metaprog-proposals-review` 定点复核探针 `q04`（`ledger_seq.ts alloc G 2` 领号） | 规范-编译器口径差 / 表达力缺口 | R03 §1.5 IT-1 / IT-2 / IT-4、R15（`E0516` 文案） | 已拍板 | 2026-12-12 拍板选 **A**（开放，限内层为单个形参）；前置 `G-64` 落地与 `D455`/`D456` 修复，排在 `std.json`（S2c）之前 |
| [**G-64**](#g-64) | 嵌套可空 `(T?)?` 的语义未定义：检查器接受；`jrt` 把 `some(null)` 与 `null` 合成一层；C99 编译失败（`opt_opt_i64` 与 `opt_i64` 赋值不兼容） | `T-20261211-metaprog-proposals-review` 评审探针 `p01`/`p01b`/`p02`/`p02b`（`ledger_seq.ts alloc G 2` 领号） | 规范缺口（类型系统）+ 双后端不一致 | R02 §6、R14（`TypeExpr` 可空后缀）、R15 | 已拍板 | 2026-12-12 拍板选 **B**（允许嵌套且不合并：`some(null) != null`，源码仍不接受裸 `T??`）；同批改 `R02 §6` 与 `jrt`/C99 双后端，排在 `G-63` 与 S2a/S2c 前 |
| [**G-65**](#g-65) | `R19` `spin.target_arch` / `spin.target_os` 封闭值集（`{"x86_64","aarch64","riscv64","wasm32"}` 与 `{"linux","macos","windows","wasi","freestanding"}`）未覆盖真 32 位 x86（`i686` / `x86`）、32 位 ARM（`armv7` / `arm`）及 `freebsd` 等目标，现行 `--target=i686-pc-windows-msvc` 等 32 位构建在求值 `spin.target_arch` 时只能失败关闭 | `T-20261211-s3-spin-1-platform-if-d166-d241` 第 0 步核对补充（`ledger_seq.ts alloc G 1` 领号） | 规范缺口（跨平台目标封闭值集） | R19 §3（`P-30 §3.2.1`） | 已验收 | `T-20261213-s3-spin-3-const-fn-eval-g65` 已同批回填 `R19 §3`、`target_config.ts`、`jenny_cli.ts` 与 `spin_if_tests.ts`，自检通过，待独立验收 |
| [**G-66**](#g-66) | 跨包场景下依赖包中 `pkg` 可见性的固有方法是否充当另一包 `trait impl` 的提供者：Q3 = A 仅裁定“模块私有固有方法”跨包不算提供者，未涉及 `pkg`；2026-12-19 用户拍板选 **A**（跨包不算提供者） | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 第 0 步核对补充 #3（`ledger_seq.ts alloc G 1` 领号） | 规范缺口（跨包可见性与方法提供者次序） | R03 §1.5 `IT-4`、R05 §1 | 已回填 | `T-20261219-front-r2p-impl-provider-table` 已同批回填 `R03 §1.5 IT-4` 与 `ImplProviderTable`，自检通过，待独立验收 |
| [**G-67**](#g-67) | `.jni` 的 trait `impl` 列出无体方法、`.jn` 只有同名固有方法、trait 无默认体时，`R03 §1.5 IT-4` 说声明桩回落到固有方法，`R15` `E0104` 行说必须有函数体，两处结论相反 | `T-20261219-front-r2p-impl-provider-table` 首轮验收探针 `H34`（`ledger_seq.ts alloc G 1` 领号） | 规范矛盾（方法提供者次序与蓝图配对） | R03 §1.5 `IT-4`、R15（`E0104`） | 待裁定 | 编译器现报 `E0104` + `E0317`；裁定前维持现状 |

## 条目详情

### G-60

> **类型集上的固有 / 内建关联类型缺口：跨符号或跨宽度的标量方法无法在 `SignedInt` / `UnsignedInt` / `Int` 泛型上下文中直接调用**

- **来源**：2026-12-08 `agy-code` 与用户在 `Orch-Std-4` Pilot `std.math.int` 泛型化评审中识别并指示登记（经 `node tools/ledger_seq.ts alloc G 1 --task T-20261208-std-pilot-math-int` 领号）
- **类别**：表达力缺口 / 语言特性待评估（不构成健全性隐患，现行 `v0.2` 规则自洽）
- **触及卷**：[`R03 §1.1` / `§2`](../design/specs/reference/03_traits_and_generics.md)、[`R14`](../design/specs/reference/14_grammar_reference.md)、[`R17`](../design/specs/reference/17_builtins_registry.md)（[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)）
- **缺口**：
  1. 现行 `R03 §1.1` 已支持 `trait` 关联类型声明（`type Name: Bound`）、`impl Trait for Type` 绑定（`type Name = ConcreteType`）与点号投影 `T.Name`，但内建数值类型集 `SignedInt` / `UnsignedInt` / `Int` / `Float` 为纯类型并集别名（`i8 \| i16 \| ...`），且标量固有接口不支持关联类型（如 `i64.Unsigned = u64`、`i64.Bytes = [8]u8`）；
  2. 按 `R03 §2` 规则，经类型集形参 `T: A \| B` 调用方法时，各候选方法经 `Self -> T` 还原后的返回类型必须逐位一致；因此返回同型的运算（`checked_mul`、`div_euclid`、`midpoint`、`checked_pow`）可直接写成 `<T: SignedInt>` / `<T: Int>` 泛型，但返回类型随位宽/符号变化的内建方法（如 `unsigned_abs()` 返回 `u8`/`u16`/`u32`/`u64`/`usize`，`to_le_bytes()` 返回 `[1]u8`/`[2]u8`/`[4]u8`/`[8]u8`）在 `<T: SignedInt>` 下直接报 `E0345_TYPE_MISMATCH`（如 `i8` 与 `i16` 返回 `u8` vs `u16` 不一致），导致 `gcd_signed<T: SignedInt>(a: T, b: T) -> T.Unsigned` 等跨符号数值泛型无法零样板表达；
  3. 现行绕过方式是用户自建桥接 Trait（如 `trait HasUnsigned { type Unsigned: UnsignedInt; fn to_uabs(self) -> Self.Unsigned }`）并逐一 `impl`；该路径静态检查已通过，但 `jrt` 侧存在关联类型投影传给类型集函数报 `unrunnable` 的独立缺陷（已登记 [`D421`](./compiler.md#d421)）。
- **待论证要点**（须结合 Jenny A/B/C 三角“保低心智负担”取舍在 `v0.3` 提案中权衡）：
  - **方案 A（零文法改动 · 内建/标准数值 Trait + 空块盖章）**：保持类型集极简，修通 `D421` 后在 `builtin` 或 `std` 提供 `Signed` / `IntBytes` 等协议 Trait（附 `type Unsigned: UnsignedInt` / `type Bytes`）并用空块盖章绑定到标量；
  - **方案 B（语言级扩展 · 允许固有 `impl` / 标量声明关联类型并在类型集上统一投影）**：允许 `impl i64 { pub type Unsigned = u64 }` 并在 `scalars.jni` 将返回签名写为 `unsigned_abs(self) -> Self.Unsigned`，类型集一致性检查按 `Self.Assoc -> T.Assoc` 归一；表达力最自然，但触动 `R03`、`R14`、`R17`、检查器与双后端；
  - **方案 C（维持现行边界）**：类型集限定用于输入输出同型运算，跨符号/跨宽度标准库函数保持具体类型后缀（如 `gcd_i64`）或标准 Trait。
- **状态轨迹**：
  - **待裁定**（2026-12-08 `agy-code` 按用户指示登记，待 `v0.3` 结合 `Wave 1A` 数值与编解码模块实践频率立提案论证；关联编译器缺陷 [`D421`](./compiler.md#d421)）
  - **待裁定（暂缓观察）**（2026-12-12 用户确认先观察，待 `S3-Spin-3` 落地后冻结标准库批次 S1 `std.math`/`std.codec` `.jni` 时结合真实需求频率再裁定方案 A 或 C）
  - **已拍板**（2026-12-12 用户拍板选 **A**：保持类型集极简纯并集、守住 `const fn` 仅做纯值计算防火墙、不引入固有 `impl` 关联类型；关联缺陷 `D421` 已于 `Std-Found-2a` 验收关闭，跨符号/跨位宽泛型统一以现行 Trait 关联类型 + 约束别名实现，按需在冻结批次 S1 `std.math` 或 `library/builtin/scalars.jni` 时落地）

### G-61

> **“裸布尔实参必须写形参标签”只有规范条文，没有诊断码，编译器不检查**

- **来源**：2026-12-10 `claude-acceptance` 于 `T-20261210-std-found-5-skill-refresh` 独立验收中核对知识包“`carrying_add` / `borrowing_sub` 的裸布尔实参须写 `carry:` / `borrow:` 标签”说法时发现（探针 `2026-12-10_std_found_5_skill_refresh_acceptance_probes/H02_negative/n5_carry_unlabeled.jn`，报告 [`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)）；经 `node tools/ledger_seq.ts alloc G 1 --task T-20261210-std-found-5-skill-refresh` 领号
- **类别**：规范-编译器口径差（不构成健全性隐患：只影响调用处可读性）
- **触及卷**：[`R01`](../design/specs/reference/01_declarations_expressions_and_control_flow.md) 第 32 行“具名参数与默认参数”、[`R15`](../design/specs/reference/15_diagnostics_registry.md)（无对应登记码）
- **缺口**：
  1. `R01` 写明“实参为裸布尔字面量（`true` / `false`）或跳过前方默认参数时，必须书写参数名标签”；
  2. `R15` 没有为“裸布尔实参缺标签”登记诊断码，编译器也没有实现检查：用户函数 `g(1, true)`、方法 `s.m(false)`、内建方法 `u8 { 1 }.carrying_add(u8 { 2 }, true)` 均 `check` 零诊断（待验树与 merge-base `2b1631b4` 基线相同）；
  3. `jenny-coding` 知识包按规范要求写了带标签的用法，没有错；但 AI 编码模型写出不带标签的代码时不会收到任何提示。
- **待论证要点**：方案 A：登记新诊断码（错误或警告）并实现检查，补规范语料正反例；方案 B：把 `R01` 措辞改为风格建议（“建议”），与现行编译器行为一致。
- **状态轨迹**：
  - **待裁定**（2026-12-10 `claude-acceptance` 登记；基线既有，非本单引入）
  - **已拍板**（2026-12-12 用户拍板选 **B**：将 `R01` 第 32 行“裸布尔字面量实参必须写参数名标签”降为风格建议“建议”，保留 `jenny-coding` Skill 推荐写法，未来交由 `jenny lint` / `codequality` 提示；待随后续规范同步单更新 `R01` 后关闭）

### G-62

> **`RT-Vol.1 §2.3` 的 `StringBuf` 原地冻结与 `§2.2` 的 `String` 释放尺寸不一致**

- **来源**：2026-12-11 `claude-acceptance` 在 `T-20261211-p06v2-p23b-proposals-review` 中对 `P-06 v2` 做独立红队评审（[附录 B](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-b独立红队评审报告claude-acceptance2026-12-11) B-2）时发现；经 `node tools/ledger_seq.ts alloc G 1 --task T-20261211-p06v2-p23b-proposals-review` 领号。
- **类别**：跨卷冲突（运行期专卷内部条文自相矛盾）。尚无实现：`StringBuf` 随 `P-06` 落地，`runtime/c99/` 中目前没有对应代码。
- **触及卷**：[`RT-Vol.1`](../design/specs/runtime/01_allocator_and_string_rt.md) §2.2（`__jn_str_release` 按 `8 + byte_len` 释放）、§2.3（`StringBuf` 按 `8 + cap` 分配，`into_string` 原地冻结）。
- **缺口**：
  1. §2.3 第 2 条在 `len > 0` 时直接改写头部返回 `String`，没有处理 `cap > len`；
  2. 该 `String` 在 `rc` 归零时按 `8 + byte_len` 释放，与分配尺寸 `8 + cap` 不一致；
  3. `runtime/c99/rt_core.c` 的 `audit_record_free` 在 `--rt-audit=alloc` 下发现尺寸不符即 `abort`（“free layout mismatch”）；按尺寸分桶的分配器也会错桶；
  4. 插值脱糖总是按估算容量预分配，`cap > len` 是常态。
- **裁定**：2026-12-11 用户拍板 [`P-06 v2.2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md) `P06-Q11 = A`：
  - `cap == len` 时原地冻结；
  - `cap > len` 时由实现强制 `__jn_try_realloc(hdr, 8 + cap, 8 + byte_len, 8)` 收缩，失败时回退为精确分配加拷贝。
- **落地**：随 `P06-2` 切片同批修订 `RT-Vol.1 §2.3` 第 2 条并实现 `StringBuf`。验收须在 `--rt-audit=alloc` 下覆盖 `cap > len` 冻结用例。
- **状态轨迹**：
  - **已拍板**（2026-12-11 `claude-acceptance` 登记；用户同日拍板 `P06-Q11 = A`；待 `P06-2` 落地）
  - **待验收**（2026-12-15 `agy-code` 在 `T-20261215-p06-2-stringbuf-fmt-interp-literals` 同批修订 `RT-Vol.1 §2.3` 并落地 `runtime/c99/rt_core.c` `__jn_strbuf_into_string` `cap > len` 强制收缩冻结与 `JENNY_RT_AUDIT_ALLOC=1` / ASan·UBSan / 双后端回归验证，提交 `3dc250d92` / `901c9ef32`；自检通过，待独立验收）
  - **待验收（返工自检）**（2026-12-15 `agy-code` 完成独立验收返工三项 R1/R2/R3，提交 `4be704c20`，主控 `verify` 52/52 全绿；自检通过，待独立验收复验）
  - → **已验收（根本，报告 2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md）**（2026-12-15 `claude-acceptance` 第 2 轮返工复核，验收对象 `dad9c9d8`）

### G-63

> **泛型可空目标 `impl<T: Tr> Tr for T?` 是否开放：规范未表态，编译器按裸形参拒绝**

- **来源**：2026-12-11 `claude-acceptance` 在 `T-20261211-metaprog-proposals-review` 对 `P-16 v2.1` 定点复核时实测（[附录 C.5](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#c5-复核中观察到的现行缺口不属本提案缺陷供登记参考)，探针 [`q04_blanket_nullable_impl.jn`](../tests/2026-12-11_metaprog_rereview_probes/q04_blanket_nullable_impl.jn)）；经 `node tools/ledger_seq.ts alloc G 2 --task T-20261211-metaprog-proposals-review` 领号；用户同日确认按“规范缺口、待裁定 A/B”登记。
- **类别**：规范-编译器口径差；表达力缺口。
- **触及卷**：[`R03`](../design/specs/reference/03_traits_and_generics.md) §1.5 `IT-1`（第 219–230 行）、`IT-2`、`IT-4`；[`R15`](../design/specs/reference/15_diagnostics_registry.md) `E0516` 文案。
- **缺口**：
  1. `IT-1(d)` 只写“目标不得是裸 `impl` 形参（`impl<T> Tr for T`）”，未提 `T?`；
  2. 编译器 `compiler/src/verify/decl_check/decl_rules.ts` 第 651–655 行 `illegalTarget` 显式把 `p.k === "nul" && p.inner.k === "p"` 判为非法（可空接收者按内层分桶，`T?` 落入通配桶），`impl<T: FromJ> FromJ for T?` 报 `E0516`；
  3. `E0516` 自带修复建议写“须是名义头/元组/切片/数组/闭包/可空等完整类型”，与 2 不一致；
  4. 语言已为内建协议提供同类提升（`R03` 第 86–89、107 行：`T: Eq` ⇒ `T?: Eq`，`Hash` 同理，`T?` 的 `Default` 取 `null`），用户 trait 没有对等能力。
- **需求面**：`P-16 v2.2` 字段级可空已用 `$f.is_nullable` + `$f.type.inner` 绕开，不依赖本条；`std.json` 的容器元素级可空（`Vec<i64?>`、`Vec<Address?>`）在没有本写法时需逐个具体类型手写 `impl FromJson for X?`。
- **待裁定**：
  - **A（推荐）**：开放 `impl<T: Tr> Tr for T?`（仅限内层为单个 `impl` 形参的可空目标）。重叠沿用 `IT-4(b)`（与 `impl Tr for i64?` 可合一即 `E0317`）；内建 trait 对 `T?` 仍按 `E0513` 孤儿规则禁止。编译器须改方法查找分桶（只在接收者为可空类型时匹配）；前置 `G-64` 裁定，并先修 [`D455`](./compiler.md#d455)、[`D456`](./compiler.md#d456)；
  - **B**：把编译器现状写进规范——`IT-1(d)` 补“含内层为裸形参的 `T?`”，改正 `E0516` 修复建议措辞；`std.json` 对可空元素改为逐个具体类型实现或 `@spin` 模板处理。
- **落地**：裁定后按 `spec_change_sop.md` 同批改 `R03`、`R15` 与编译器；时机建议在标准库批次 S2c `std.json` 之前。
- **状态轨迹**：
  - **待裁定**（2026-12-11 `claude-acceptance` 登记；评审线推荐 A）
  - **已拍板**（2026-12-12 用户拍板选 **A**：开放 `impl<T: Tr> Tr for T?`（仅限内层为单个 `impl` 形参的可空目标），重叠沿用 `IT-4(b)`，内建 trait 仍守 `E0513` 孤儿规则；前置 `G-64` 落地与 `D455`/`D456` 修复，排在标准库批次 S2c `std.json` 之前同批改 `R03`/`R15` 与编译器）

### G-64

> **嵌套可空 `(T?)?` 语义未定义：检查器接受，`jrt` 合并层，C99 编译失败**

- **来源**：2026-12-11 `claude-acceptance` 在 `T-20261211-metaprog-proposals-review` 对 `P-16 v2` 独立评审时实测（[附录 A](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#附录-a独立红队评审报告claude-acceptance2026-12-11) B2 第 2 条，`P16-Q9`；探针 [`p01`](../tests/2026-12-11_metaprog_review_probes/p01_nested_nullable_run.jn)、[`p01b`](../tests/2026-12-11_metaprog_review_probes/p01b.jn)、[`p02`](../tests/2026-12-11_metaprog_review_probes/p02_take_nested.jn)、[`p02b`](../tests/2026-12-11_metaprog_review_probes/p02b.jn)）；经 `node tools/ledger_seq.ts alloc G 2 --task T-20261211-metaprog-proposals-review` 领号；用户同日确认登记。
- **类别**：规范缺口（类型系统）；双后端不一致。
- **触及卷**：[`R02`](../design/specs/reference/02_type_system.md) §6（可空类型）、[`R14`](../design/specs/reference/14_grammar_reference.md)（可空后缀与分组类型）、[`R15`](../design/specs/reference/15_diagnostics_registry.md)。
- **缺口**：
  1. `R02 §6` 未定义 `(T?)?`（外层 `some(null)` 与 `null` 是否区分）；
  2. 检查器接受 `var x: (i64?)? = null` 及赋值、`mem.take`（`p01`、`p02` 零诊断）；
  3. `jrt` 合并层：把内层 `null` 赋给 `x` 后 `x == null` 为真（`p01b` 期望 `r = 101`，实得 `11`）；`mem.take` 外层 `some(null)` 的槽位，返回值 `== null`（`p02b` 期望 `11`，实得 `10`）；
  4. C99 `C_COMPILE_FAILED`：`assigning to 'jn_opt_8_opt_opt_i64_…' from incompatible type 'jn_opt_8_opt_i64_…'`（`p01`、`p02`）；
  5. 泛型代入也会产生 `(T?)?`（如 `fn f<T>(x: T?)` 以 `T = i64?` 实例化），并影响 `G-63` 的 `T?` 目标匹配。
- **待裁定**：
  - **A**：静态禁止——源码写出 `(T?)?`（含分组、别名展开）报错，泛型代入后出现另报实例化期错误（仿 `R02 §6` 第 6 条 `E0304` / `E0305` 的双码结构），新码合入时由 `R15` 分配；
  - **B**：定义不合并语义（外层 `some(null)` ≠ `null`），同批修 `jrt` 与 C99 的表示与比较。
- **落地**：裁定后同批改 `R02 §6`、`R15` 与编译器双后端；`P-16 v2.2` 已用双槽位绕开（`P16-Q9`），不阻塞元编程三件套。
- **状态轨迹**：
  - **待裁定**（2026-12-11 `claude-acceptance` 登记）
  - **已拍板**（2026-12-12 用户拍板选 **B**：定义嵌套可空 `(T?)?` 不合并语义，严格区分外层空 `null` 与内层空 `some(null)`，保障 `Vec<T?>.pop()` / `std.slice.first<T?>` / `HashMap<K, V?>.get()` 与形式化验证 `some(x) != null` 不变量；源码因 `??` 为算符仍不接受裸 `T??`，仅显式 `(T?)?` 与泛型代入合法；待随专项切片同批改 `R02 §6` 及 `jrt`/C99 双后端，排在 `G-63` 与 S2a/S2c 之前）

### G-65

> **`R19` `spin.target_arch` / `spin.target_os` 封闭值集未覆盖真 32 位 x86（`i686`）、32 位 ARM（`armv7`）及 `freebsd` 等目标**

- **来源**：2026-12-12 `claude-acceptance` 于 `T-20261211-s3-spin-1-platform-if-d166-d241` 第 0 步核对补充提出，`agy-code` 经 `node tools/ledger_seq.ts alloc G 1 --task T-20261211-s3-spin-1-platform-if-d166-d241` 领号登记。
- **类别**：规范缺口（跨平台目标封闭值集；不阻塞 `S3-Spin-1`，当前仅在求值到未覆盖属性时失败关闭报 `E0344`，不含 `@spin` 的 `--target=<triple>` 构建不受影响）。
- **触及卷**：[`R19`](../design/specs/reference/19_comptime_and_spin.md) §3（源出 `P-30 §3.2.1`）。
- **缺口**：
  1. `P-30 §3.2.1` 与 `R19 §3` 将 `spin.target_arch` 封闭候选集定为 `{"x86_64", "aarch64", "riscv64", "wasm32"}`，`spin.target_os` 封闭候选集定为 `{"linux", "macos", "windows", "wasi", "freestanding"}`；
  2. 编译器现有真 32 位 C99 构建路径（`backend/c99/driver.ts:125` Windows 侧 `--target=i686-pc-windows-msvc` 与 Linux/macOS `-m32`）以及常见的 32 位 ARM（`armv7` / `arm`）与 `freebsd` 宿主均不在上述封闭集合内；
  3. 按失败关闭原则，三元组或宿主中出现未覆盖取值时不得静默映射为封闭集内近似值（如不得将 `i686` 映射为 `"x86_64"`），因此当前在这些目标上求值 `spin.target_arch` / `spin.target_os` 会报 `E0344`。
- **待裁定**：
  - **A（推荐）**：向 `R19 §3` `spin.target_arch` 扩充 32 位原生架构（如 `"x86"`、`"arm"`）与按需扩充 `spin.target_os`（如 `"freebsd"`），并在三元组映射表中将 `i386`/`i686`/`ia32` 归一为 `"x86"`、`arm`/`armv7` 归一为 `"arm"`；
  - **B**：维持现行 4 架构 + 5 OS 封闭集合，真 32 位跨平台分流统一使用 `spin.target_pointer_width == 32`。
- **状态轨迹**：
  - **待裁定**（2026-12-12 `agy-code` 按 `T-20261211-s3-spin-1-platform-if-d166-d241` 第 0 步核对补充登记）
  - **已拍板**（2026-12-12 用户拍板选 **A**：向 `R19 §3` `spin.target_arch` 扩充 `"x86"`（三元组 `i386`/`i686`/`ia32` 归一）与 `"arm"`（`arm`/`armv7` 归一），`spin.target_os` 扩充 `"freebsd"`；待随后续 `R19` 切片或小单同步改 `R19 §3` 与 `target_config.ts` 落地）
  - **已回填**（2026-12-13 `agy-code` 于 `T-20261213-s3-spin-3-const-fn-eval-g65` 同批落地：`R19 §3` 封闭集合、`compiler/src/sema/target_config.ts` 三元组/CLI 归一（`i386`/`i686`/`ia32`→`"x86"`、`arm`/`armv7`/`armv7a`/`armv7l`→`"arm"`、`freebsd`→`"freebsd"`）、`compiler/src/jenny_cli.ts` 帮助文案与 `compiler/tests/sema/spin_if_tests.ts` 测试；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md）**（2026-12-14 `claude-acceptance`，`T-20261213-s3-spin-3-const-fn-eval-g65` 返工复核 2；探针 `pos/g01_exp1..4` 在 `i686-pc-windows-msvc` / `i586-pc-windows-gnu` / `armv7-unknown-linux-gnueabihf` / `x86_64-unknown-freebsd` / `aarch64-apple-darwin` 下均走对分支，`mips-*` / `riscv32imac-*` / `*-solaris` 仍失败关闭报 `E0344`）

### G-66

> **跨包场景下依赖包的 `pkg` 固有方法是否充当另一包 `trait impl` 的提供者**

- **来源**：2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 第 0 步核对补充 #3 提出，`agy-code` 经 `node tools/ledger_seq.ts alloc G 1 --task T-20261218-front-r2a-canonical-module-q5-q8` 领号登记。
- **类别**：规范缺口（跨包可见性与方法提供者次序；不阻塞 `R2a`，当前维持现行一致行为且双端无健全性分叉）。
- **触及卷**：[`R03`](../design/specs/reference/03_traits_and_generics.md) §1.5 `IT-4`、[`R05`](../design/specs/reference/05_modules_and_blueprints.md) §1。
- **缺口**：
  1. 决策 Q3 = A 明确裁定“同包内私有固有方法按 `IT-4` 字面算提供者，跨包模块私有固有方法不算另一包 `trait impl` 的提供者”，但未涉及声明在依赖包 `.jni` 中的 `pkg` 固有方法；
  2. `R05 §1` 规定 `pkg` 仅对同包可见、跨包不可直接调用；而按现行编译器行为（`develop` 基线与 `R2a` 返工 3 一致），依赖包 `pkg fn hid(self) -> i64` 仍被纳入外部视图并充当下游包空块 `impl My for P {}` 的固有提供者（必需方法空块通过、同签名默认体返回 `5`、签名不符报 `E0511`，`canonical_module_tests.ts` #26 已锁 3 条回归）；
  3. 需要裁定跨包 `pkg` 固有方法究竟应当与模块私有固有方法同等对待（跨包不算提供者），还是维持“在 `.jni` 蓝图可见即参与提供者次序”的现状。
- **待裁定**：
  - **A**：跨包 `pkg` 固有方法与模块私有固有方法一致，均不充当另一包 `trait impl` 的提供者（将 `core/ast.ts#inherentMethodCoversTraitImpl` 中 `inherentVis === "pkg"` 收口到同包分支，同步增补 `R03 §1.5 IT-4`）；
  - **B**：维持现行行为——仅“模块私有固有方法”跨包不充当提供者，凡在 `.jni` 声明的 `pub`/`pkg` 固有方法均参与提供者次序（同步在 `R03 §1.5 IT-4` 写明）。
- **状态轨迹**：
  - **待裁定**（2026-12-18 `agy-code` 按 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 第 0 步核对补充 #3 领号登记，不阻塞本单）
  - **待裁定（补充证据）**：现状下依赖包的 `pkg` 方法签名不同会让下游报 `E0511`（`GA3`），签名相同会替换下游默认体（`GA2`）；`library/`、`benchmarks/` 没有 `impl` 内的 `pkg fn`。建议选 A，见[设计](../plan/2026-12-19_impl_provider_table_design.md) §1 P1（2026-12-19 `claude-code`，`T-20261219-front-r2a-post-provider-debt-design`）
  - **已拍板（选 A）**：2026-12-19 用户拍板 P1 = **A**——跨包 `pkg` 固有方法与模块私有固有方法一致，均不充当另一包 `trait impl` 的提供者；同步更新 `R03 §1.5 IT-4` 并排入 `T-20261219-front-r2p-impl-provider-table` 落地（`agy-design`）
  - → **已回填，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：已更新 `R03 §1.5 IT-4` 并在 `compiler/src/sema/impl_providers.ts#inherentMethodCoversTraitImpl` 中收口 `pkg` 仅限同包充当 trait `impl` 提供者；新增语料 `E0511-P5`、更新 `canonical_module_tests.ts` #26 与探针 `GA2`/`GA3`/`GA8a` 全通过（`GA8b`/`GA1`/`GA7`/`GA9` 直接调用侧仍归 `D76`）。

### G-67

> **`.jni` 的 trait `impl` 无体声明桩能否由同包固有方法满足（trait 无默认体时）**

- **来源**：2026-12-19 `claude-acceptance` 于 `T-20261219-front-r2p-impl-provider-table` 首轮验收提出（报告 [`2026-12-19_front_r2p_impl_provider_table_acceptance.md`](../tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md) §4，探针 `H34`），经 `node tools/ledger_seq.ts alloc G 1` 领号登记。
- **类别**：规范矛盾（不影响健全性，编译器当前保守拒绝）。
- **触及卷**：[`R03`](../design/specs/reference/03_traits_and_generics.md) §1.5 `IT-4`、[`R15`](../design/specs/reference/15_diagnostics_registry.md) `E0104` 行。
- **缺口**：
  1. `R03 §1.5 IT-4`（本单 `18e0e0f50` 新增文字）：“无函数体的声明桩不计为写出体，继续回落 ②、③”，② 是固有方法，因此应接受；
  2. `R15` `E0104` 行：`impl Trait for T` 中显式声明的方法在配对 `.jn` 中无函数体即报，只豁免空块盖章与由 trait 默认方法体提供的情形，因此应拒绝；
  3. 编译器直接检查该模块报 `E0104` + `E0317`，与 `R2a` 探针 `C09a` 的期望一致。trait 有默认体时两处条文不冲突，不在本条范围内。
- **待裁定**：
  - **A**：以 `E0104` 为准，在 `IT-4` 写明“trait 无默认体时，`.jni` 列出的方法仍须在 `.jn` 写函数体”，并确认是否只报 `E0104`、不叠报 `E0317`；
  - **B**：以 `IT-4` 为准，在 `E0104` 行增加“由固有方法满足”的豁免，编译器改为接受并调用固有方法。
- **状态轨迹**：
  - **待裁定**（2026-12-19 `claude-acceptance` 于 `T-20261219-front-r2p-impl-provider-table` 首轮验收登记，不阻塞该单返工）

## 不入台账的已裁定项

以下项是实现策略或编译器修复，不改语言规则：

- F4（`.*` 报 `E0501`，解析器修复）；
- R6-F2（随类型推断收口）；
- G1（`jrt` GC 审计模式）、G2（首版不做 GC 静态消除）——历史计划 §7 的实现路线决定；
- M-S1、M-S2（内存简化）——走完整提案流程，见历史计划 §8.4。

## 统计（全口径：现行 + 归档）

> 仅在阶段准出报告或归档整理时按实际条目汇总刷新，平时新增 `G-xx` 无需逐条手改本表；按计划 §5 第 5 条作为阶段准出“规范成熟度”统计输入。

| 状态 | 条数 | 位置 |
| :--- | :-: | :--- |
| 已回填 / 已验收 / 已关闭 | 59 | [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md) |
| 已拍板（待落地） | 5 | 本文件（`G-60`、`G-61`、`G-62`、`G-63`、`G-64`） |
| 待裁定 | 0 | — |
| 待验收（已回填落地） | 1 | 本文件（`G-65`） |
| **合计** | **65** | `G-01`～`G-65` |

## 变更记录

- 2026-12-07：台账卡片化与首次归档（`agy-code`，[任务日志](../log/tasks/T-20261207-spec-gap-ledger-archive.md)）：将本文件升级为与 `compiler.md` 一致的“7 列总览表 + `### G-xx` 详情卡片”格式（同步扩展 `tools/lib/ledger_rules.ts` 支持带连字符编号 `G-xx` 纳入 `preflight` 第 7 项守卫）；修复 `G-03` 历史未转义 `|` 导致的列错位；为已于 `P-12 v2.1` / `C99-1` 对齐 `RT-Vol.3` v2.2 的 `G-35` 追加已回填轨迹；将全部 55 条已回填/已验收/已关闭条目归档至 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)，本文件仅留 4 条开放待裁定项（`G-38`、`G-47`、`G-53`、`G-54`）并刷新统计表。
- 2026-12-07：归档 `G-38`、`G-47`、`G-53`、`G-54`（`claude-acceptance`，[返工复核报告](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md)）：四项随 `T-20261207-spec-gaps-g38-g47-g53-g54` 落地并验收（根本），总览行与整卡移至 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)，状态轨迹原样保留；本文件暂无开放条目，统计表同步刷新。
- 2026-12-11：台账核对整理（`agy-code`，[任务日志](../log/tasks/T-20261211-ledger-archive.md)）：刷新统计表（`G-60`/`G-61` 2 条待裁定，全口径合计 61 条 `G-01`～`G-61`），卡片内容与状态轨迹零改动。
