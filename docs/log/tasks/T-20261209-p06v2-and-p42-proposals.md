# T-20261209-p06v2-and-p42-proposals：修订 `P-06 v2` 字符串与流式格式化提案，起草 `P-42`（`Std-Found-2b`）硬件算术内建微型提案

- **Agent：** agy-design
- **状态：** ✅ 已完成
- **来源：** 用户会话交代，承接 [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §1.3 / §1.4 / §3.3 / §6.1 已拍板的架构方向完成两份前置提案文本落盘
- **分支和起点：** `develop`，`da467a3a`

## 做了什么

1. **修订 [`P-06 v2`（`string_formatting_builder_and_literals_proposal.md`）](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)**：
   - 按 2026-12-09 用户确认的三项核心架构重构全文，并附附录 A 对账表逐条闭环 [2026-11-02 阶段 2 评审](../../tests/2026-11-02_stage2_proposals_review.md) §3.7 的 `B1`（4 个码冲突，改配全仓空闲码 `E0119_MULTILINE_STRING_INDENT`）、`M1`（`own __b.into_string()` 修正为 `__buf.into_string()`）、`M2`（废除伪方法 `str.fmt`，全体 `error`/`AnyError` 自动实现 `Display` 严格桥接 `R04` `format()` 且禁手写覆写 `E0218`）与 `M3`（全尺寸切 `isize`、第二字位域按字长 $W = 8P$ 参数化）；
   - 锁死 `"..."` 与 `` `...` ``（免 `\` 转义、```` `` ```` 转义 `` ` ``、CRLF 归一化、闭合 `` ` `` 列公共缩进剥离）× 可选 `f` 前缀 `{expr}` 零暗语插值（`{{`/`}}` 转义花括号）的 $2 \times 2$ 词法语法、`out: mut dyn FmtWrite` 三端流式汇聚、预置 `ptr - 8` RC 头 $O(1)$ 零拷贝 `StringBuf`、`Display`（`fmt_display`）与全 `struct` 自动合成 `pub`-only `Debug`（`fmt_debug`）及 `std.fmt` 强类型包装器，收敛 `P06-Q1`～`Q5` 边界细则。
2. **起草 [`P-42 v1`（`scalar_hardware_arithmetic_intrinsics_proposal.md`）](../../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md) 并登记总索引**：
   - 按“硬件不可替代性”唯一准入准则定义 `scalars.jni` 新增 4 组共 **76** 处标量方法声明（`E26` 方法总数预期 `564 → 640`）：① `f32`/`f64` `mul_add`（要求 `jrt` `BigInt` 精确单次舍入确保 `E50` 0 ULP 同构）与 `round_ties_even`；② 无符号 `widening_mul -> (Self, Self)` 与 `carrying_add`/`borrowing_sub -> (Self, bool)`；③ 全 10 整数 `reverse_bits`；④ 全整数 `overflowing_{add,sub,mul,neg,shl,shr}`（+ 有符号 `overflowing_abs`）；同时明确将 `div_euclid`/`midpoint`/`ilog2`/`next_power_of_two`/`gcd`/`checked_pow` 排除在内建表之外；
   - 核查 [`compiler/src/sema/builtin_target_alias.ts`](../../../compiler/src/sema/builtin_target_alias.ts) L51–59，新定位并纳入 `mapTargetAliasType` 对元组返回类型 `(u64, u64)` / `(i64, bool)` 递归映射为 `(usize, usize)` / `(isize, bool)` 的必改触点，以及 C99 `emit_builtin.ts` 既有位计数/字节反转/受检算术升级为 GCC/Clang `__builtin_*`（含 `v == 0` 防 UB 短路）的完整映射表；
   - 同步更新 [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md)（活跃提案 22 份）与清障计划交叉链接。

## 提交

见 `git log --grep='^Task: T-20261209-p06v2-and-p42-proposals$'`。

## 验证

- 临时目录只读基线实测：`p06_backtick.jn`（`E0105`）、`p06_fstr.jn`（`E0347` + `E0336`）、`p06_struct_tostr.jn`（`E0339`）、`p42_{fma,wmul,rev,ovf}.jn`（`E0339`）及 `p42_fma_loss.jni` 双舍入精度损失（`(1+ε)(1-ε)-1 == 0.0`）全部实跑核实；
- `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）；
- `node compiler/tools/spec_audit.ts`：退出码 `0`（17 章正式规范零债门禁全 `0`）。

## 没做 / 交接

- 两份提案均为拍板前提案文本（严守铁律 3，未改动 `R01`–`R17`、`library/builtin/*.jni` 与编译器源码）；待独立评审或用户对 `P06-Q1`～`Q5` 与 `P42-Q1`～`Q3` 整案拍板后，分别随 `M0.3.1`（`P06-1`～`3`）与 `Std-Found-2b` 同批落地。

## 需留意事项（告知）

- 实施 `Std-Found-2b`（`P-42`）时，务必先改 `compiler/src/sema/builtin_target_alias.ts` 与 `builtin_index.ts` 的元组返回递归映射再跑 `builtin-sync`，否则 `usize.widening_mul` 与 `isize.overflowing_*` 在 32 位目标和 `<T: UnsignedInt>` / `<T: Int>` 候选签名一致性校验下会残留定宽 `u64`/`i64`。

## 流程摩擦

- 无。
