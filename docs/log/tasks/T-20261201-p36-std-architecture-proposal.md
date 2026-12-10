# T-20261201-p36-std-architecture-proposal：起草 `P-36` 标准库四层架构提案并建立 `builtin` 缺口与外部固有 `impl` 评估台账

- **Agent：** agy-design
- **状态：** ✅ 已完成（提案 `v1` 与 `BI1` 待独立评审论证）
- **来源：** 用户对话直接指派（衔接 [`2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) 与 [`todo.md`](../../plan/todo.md) §4）
- **分支和起点：** `develop`，`ef362225`

## 做了什么

1. **建立内建底座缺口台账 [`builtin_gaps.md`](../../ledger/builtin_gaps.md)（`BG1`～`BG7`）**：逐一核查 `library/builtin/*.jni` 全部 7 份真值文件与 `compiler/runtime/jrt.ts`，锁定全库长度/容量/下标/偏移统一采用有符号 `isize`（`usize` 仅限物理布局查询），分级登记 P0 阻塞项 `BG1`（序列原地 `.swap` 与可写切片借出）、`BG2`（字符串族 UTF-8 只读字节视图与字节构造，绑定 `D170` 同批关闭）、`BG3`（`SlotBuf` 定点写入与只读下标）及 P1 原语/宿主桥接项 `BG4`～`BG7`。
2. **建立内建外部固有 `impl` 评估单 [`builtin_inherent_impl.md`](../../ledger/builtin_inherent_impl.md)（`BI1`）**：核实编译器 `decl_rules.ts`（`E0513`）、解析器（`E0105`）与已打通的跨模块本包扩展 Trait 点调用链路，评估与 `String ↛ str` / `Vec<T> ↛ []T` 叠加后的影响面，并给出方案 A～D 四路线 7 维对比与 3 项评审决策点；同步登记 [`docs/ledger/README.md`](../../ledger/README.md)。
3. **起草语言提案 [`P-36`（`stdlib_architecture_and_rust_parity_proposal.md`）](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 并登记 [`proposal/README.md`](../../design/specs/proposal/README.md)**：确立 `library/std` 四层 16 模块无环架构（两级门面 + 对内小文件聚合、纯计算与宿主效果硬隔离、合并 `bits`→`std.math` 与 `ascii`→`std.str`、剔除 `arena_kv`）、Rust/C++ 平滑迁移 6 条机械映射总则、L1/L2 核心模块契约草案及编译器内建 `jenny query` 符号/蓝图/AST 查询机制。

## 提交

- `fc954550`：`[agy-design] docs(spec): 起草 P-36 标准库四层架构与 Rust/C++ 对标提案，并建立内建底座缺口（BG1～BG7）与内建外部固有 impl 评估（BI1）台账——基线探针 7/7 实测核实、蓝图块 2/2 零诊断`

## 验证

- **基线探针实测（7/7）**：在仓外临时目录以 `node compiler/src/jenny.ts check / run` 实测 `P1`（同根 `mem.swap` 报 `E0106`）、`P2`（`str.as_bytes` 报 `E0339`）、`P3`（`SlotBuf` 只读下标报 `E0339`）、`P4`（跨模块 `import` 激活 `str` 与 `String` 扩展 Trait 点调用，`jenny run` 1/1 pass）、`P4b`（测出 `member_access.ts` 对 `BUILTIN_HOSTS` 未覆写默认方法报 `E0339`）、`P5`（临时 `String` 扩展方法返回 `str` 视图准确拦截报 `E0207`）、`P6`（纯包调 `std.fs` 报 `E0204`）。
- **提案蓝图代码块解析检查（2/2）**：提取 `P-36` 正文两段 `.jni` 蓝图块（8 声明 / 96 AST 节点、30 声明 / 341 AST 节点）跑 `jenny.ts check`，均 0 诊断通过（修正了初稿将保留字 `val` 用作形参/字段名的语法问题）。
- **台账结构与相对链接检查**：调用 `tools/lib/ledger_rules.ts` `checkLedgerSetAppendOnly` 校验全量 `docs/ledger/*.md`（`errors = []`），校验新增与修改文档的相对路径链接全部存在且零 `file://` 绝对路径；`git commit` 触发 `pre-commit` 四项真值源检查全绿。

## 没做 / 交接

- 按铁律“拍板前不改现行规范”，未修改任何现行规范卷、`library/builtin/*.jni` 或编译器代码。
- 下一步交给异构评审线（如 `claude-acceptance`）对 `P-36`（含 `Q1`～`Q8`、`BI1` 路线选择与 `BG1`～`BG7` 范围）执行独立评审，评审闭环并经用户拍板后拆出 `BG1`～`BG6` 内建清障单与 `jenny query` 工具单。

## 需留意事项（告知）

- 探针 `P4b` 实测发现：`compiler/src/verify/decl_check/member_access.ts` 对 `BUILTIN_HOSTS` 查找方法时仅查 `dc.in.idx.methods`（由 `ImplDecl.members` 填充），漏查了 `TraitDecl` 上未在 `impl` 块覆写的默认方法（报 `E0339`）；若 `BI1` 最终拍板采用扩展 Trait 方案（B 或 C），在落地单中顺手补齐该处默认方法查找即可消除单行转发样板。
- `BG2`（字符串 `as_bytes`）落地时须与编译器台账 `D170`（`jrt` 字符串长度改按 UTF-8 字节计）同批关闭，以保证非 ASCII 串上 `s.as_bytes().len() == s.len()` 恒成立。

## 流程摩擦

- 无。
