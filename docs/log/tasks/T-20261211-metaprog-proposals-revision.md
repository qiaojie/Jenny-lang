# 任务日志：`T-20261211-metaprog-proposals-revision`（元编程三件套 `P-30` 附录 F、`P-16 v2.1`、`P-29b v1.1` 红队评审闭环修订）

- **日期**：2026-12-11
- **Agent**：`agy-design`
- **关联交接单**：[`T-20261211-metaprog-proposals-review`](../../handoff/T-20261211-metaprog-proposals-review.md)
- **起点**：`T-20261211-metaprog-proposals-review` @ `07b38f2c3`（独立红队评审提交）
- **修订提交**：`de39d1b6e`（`docs(spec)`）
- **工作位置**：worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261211-metaprog-proposals-review`（分支 `T-20261211-metaprog-proposals-review`）

## 1. 计划

1. 按 `claude-acceptance` 在 `07b38f2c3` 中的独立红队评审报告，先补正 `P-30 v2` 附录 F 并新增 F.6 四项共享底座契约与附录 H 对账表；
2. 编写并双端实测 `P-16` §4.4 与 `P-29b` §4.1 的手写 `.spun` 等价程序（`check` + `jrt` + `c99 --rt-audit=alloc`）；
3. 修订 `P-16` 至 `v2.1`（闭环 2 Blocker / 6 Major / 8 Minor，扩 `P16-Q1`～`Q9`，追加附录 B）与 `P-29b` 至 `v1.1`（闭环 6 Major / 6 Minor，扩 `P29b-Q1`～`Q6`，追加附录 B）；
4. 同步修正 `next_full_implementation_plan.md` 与 `v0.3` 协同总计划中的 3 处残留口径、更新 `proposal/README.md` 与交接单修订汇总；
5. 运行探针复跑脚本、`docs_audit.ts` 与 `spec_audit.ts` 验真后本地提交。

## 2. 双端实测记录（`docs/tests/2026-12-11_metaprog_revision_probes/`）

- 复跑脚本：[`run_probes.sh`](../../tests/2026-12-11_metaprog_revision_probes/run_probes.sh)
- [`p16_spun_decode_equiv.jn`](../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn)（双槽位 `bool` seen + 单层可空 + 内建 `T?.take()` + `guard` 构造含 `i64`/`String`/`String?`（显式 `null` 与 `some`）/`heap i64`/跳过默认字段，另测缺必填字段返 `JsonError.MissingField`）：
  - `check`：0 诊断（0 错误，0 警告）；
  - `run --fn main`（`jrt`）：`✓ main：pass`（1/1）；
  - `run --backend=c99 --rt-audit=alloc --fn main`：返回 `0`，`JENNY_AUDIT_LIVE_ALLOCS(main)=0`。
- [`p29b_spun_write_all_equiv.jn`](../../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn)（0 参空包隐式返回 `ok` + 4 参异构展开流式拼接 `"count=42, ok=true"`）：
  - `check`：0 诊断（0 错误，0 警告）；
  - `run --fn main`（`jrt`）：`✓ main：pass`（1/1）；
  - `run --backend=c99 --rt-audit=alloc --fn main`：返回 `0`，`JENNY_AUDIT_LIVE_ALLOCS(main)=0`。
- 实测附带收获：核实 `R14` `ParamList` 与 `InitList` 均不支持尾随逗号，已同步清理 `P-16` / `P-29b` 示例与 `.spun` 代码中的尾随逗号。

## 3. 门禁实测（提交态）

- `bash docs/tests/2026-12-11_metaprog_revision_probes/run_probes.sh`：退出码 `0`，`ALL_PROBES_PASSED (2/2 x 3 checks = 6/6)`（`check` 0 诊断、`jrt` pass、`c99 --rt-audit=alloc` 返回 `0` 且 `LIVE_ALLOCS=0`）；
- `node compiler/tools/docs_audit.ts`：退出码 `0`（279 个核心文档，失效链接 `0`）；
- `node compiler/tools/spec_audit.ts`：退出码 `0`（`D1 = 0, D2 = 0`）；
- 范围核对：未修改任何现行规范卷、四大真值源、生成物、编译器源码或语料；完整保留 `claude-acceptance` 在三份提案中的评审/核对附录原文。

---

## 4. 第二轮定点复核闭环修订（响应 `80f2f34ad`，提交 `67edeecaf`）

- **起点**：`T-20261211-metaprog-proposals-review` @ `80f2f34ad`（`claude-acceptance` 定点复核提交）
- **修订提交**：`67edeecaf`（`docs(spec)`）
- **闭环范围**：
  1. **`P-30 v2`（附录 J）**：修正 F.6 #3 含 `$` 保留前缀仅 `.spun` 解析模式合法（删去矛盾的 `E0317`）；新增 F.6 #5 语句级 `@spin error("literal")`（`SpinErrorStmt` + `SPIN_USER_ERROR` 三段式回指）归属 `S3-Spin-4`；
  2. **`P-29b v1.2`（附录 D）**：同步 F.6 #3 保留前缀口径（闭环 R-1），0 遗留项；
  3. **`P-16 v2.2`（附录 D）**：闭环 R-1（`$f.type.inner` + `parse_field<U: FromJson>` + 编译期 `@spin error` 拒绝 `TypeKind.Ref`）、R-2（`@spin error` 取代 `spin_compile_error`）、R-3（`Pattern` `MetaPlace` + `@spin var`/`@spin val` 运行期声明糖说明）、R-4（显式声明透明顶层 `@spin for` 与透明嵌套 `@spin if`）、R-5（`has_hidden_fields<T>()` 固定模板定义模块口径）、R-6（`@meta("json_skip")` 缺默认值编译期校验并入 `N5`）、R-7（升级原型并透明声明等价范围）。
- **升级版 `p16_spun_decode_equiv.jn` 双端实测**：
  - 新增统一受约束泛型助手 `parse_field<U: FromJson>(mut p)`（覆盖 `i64`/`String`/`Address`/`User`）、嵌套结构体 `addr: Address`、可空字段 `email: String?` 经 `try_null()` + `parse_field<String>` 分派、未知键 `skip_unknown_value()` 与记录载荷 `JsonError.MissingField { field: String }`（首次实测用 `field: literal` 命中 `E0203_VIEW_STRUCT_ESCAPE`，已按现行视图公理改为拥有型 `String` 并同步写明于 `P-16` §4.4）；
  - `bash docs/tests/2026-12-11_metaprog_revision_probes/run_probes.sh`：**6/6 通过**（`check` 0 诊断、`jrt` `✓ main：pass`、`c99 --rt-audit=alloc` 返回 `0` 且 `JENNY_AUDIT_LIVE_ALLOCS(main)=0`）；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（279 文件，失效链接 `0`）；
  - `node compiler/tools/spec_audit.ts`：退出码 `0`（`D1 = 0, D2 = 0`）。
- **范围核对**：未改现行规范卷、四大真值源、生成物、编译器源码、语料或 `docs/ledger/`；完整保留三份提案中 `claude-acceptance` 的全部附录原文。
