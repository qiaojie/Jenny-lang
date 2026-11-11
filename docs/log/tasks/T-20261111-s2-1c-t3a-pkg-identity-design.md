# T-20261111-s2-1c-t3a-pkg-identity-design：跨包模块身份键（`D60`）结构设计卡

- **日期**：2026-11-11
- **执行 Agent**：`antigravity`
- **分支**：`develop`（基线 `d1bc7799`，设计卡提交 `217540e5`）
- **状态**：自检通过，待独立评审（`claude-acceptance`）

## 做了什么

1. **基线全量定位与活体探针复现（`HEAD = d1bc7799`）**：
   - 通读 [`surface/02`](../../design/specs/surface/02_modules_and_blueprint.md)、已拍板提案 [`P-13`](../../design/specs/proposal/package_and_module_system_proposal.md)、[`next/01`](../../design/specs/next/01_traits_and_generics.md) §2.2、[`next/08`](../../design/specs/next/08_diagnostics_registry.md)、前序 [`s2_1b_4_d56_type_identity_design.md`](../../plan/archive/s2_1b_4_d56_type_identity_design.md) 以及编译器模块装载、名字解析、类型检查、借用分析、效果推导、JS 后端相关源码。
   - 在临时目录上用 `node compiler/src/jenny.ts check|run` 实测复现了 6 组基线故障并记入设计卡 §1.2：
     - `P1a_bogus`：本地路径依赖在 `[dependencies]` 设局部别名（如 `acme_json`）且内部写 `module json` 时，`ModulePaths` 误判为未装载外部模块（`unloaded`），调用不存在函数 `acme_json.nonexistent_fn(123, true)` 竟零诊断通过；
     - `P1b_typed` / `P1c`：两依赖包同写 `module json` 时，`jenny run` 分别因别名失配报 `[READ_UNINIT]` 或因 `gen.ts` 结构体表覆盖报 `构造不完整：缺字段 b`；
     - `P1d`：菱形依赖同模块名 `json` 下，将 `@acme/json` 的 `Value { a: i64 }` 传给期望 `@simd/json` 之 `Value { b: bool }` 的形参，`jenny check` 零诊断放行；
     - `P3a` / `P3c`：未在当前包 `[dependencies]` 声明的传递依赖 `import leaf` 以及绕过局部别名直接 `import json` 均零诊断放行；
     - `P4a` / `P4b` / `P4c`：同包双文件声明 `module app.dup`、`Tapestry.toml` `[modules]` 重复键均零诊断放行，配对 `.jni`/`.jn` 顶部 `module` 不一致被静默覆盖后误报 `E0347`；
     - `P5`：跨包同名 `module json` 欺骗 `checkOrphanImpls` 的 `declOwner`，导致孤儿规则 `E0513` 完全漏报。
2. **完成结构设计卡 [`docs/plan/s2_1c_t3_pkg_identity_design.md`](../../plan/s2_1c_t3_pkg_identity_design.md)**：
   - 严格落实 [`s2_1_retrospective_and_improvement_draft.md`](../../plan/s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 2 条的四要素：
     1) **基线与可复现实验**（§1）；
     2) **全管线消费方逐段核查**（§3，覆盖 `core/ast.ts`、`package.ts`、`stamp_package.ts`、`module_paths.ts`、`resolver.ts`、`type_names.ts`、`decl_check.ts`、`type_id.ts`、`sema/check.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`effect_inferencer.ts`、`check_file.ts`、`skip_gate.ts`、`gen.ts`、`jenny.ts`）；
     3) **全仓身份构造与浅拷贝 Grep 清单**（§4，定位 6 处必改站点 `C1`～`C6`，含 `decl_check.ts:5962`、`borrow_cfg/build.ts:220` 残留 `r.member.modPath` 与 `gen.ts:90` `dictTmpl` 剥离 `declKey` 的隐患）；
     4) **逐条编号的 Fail-Closed 防线 `FC-1`～`FC-7`**（§5，封死一切未声明包根或已装载路径包向 `unloaded`/`external` 回退的通道）。
   - 给出 `T3b` 三批提交与配对同构探针设计（§6）、与并行任务 `T4` 的重叠文件漂移提示表（§7）、`patch_census.py` 实测基线与目标值（§8），并将 3 项规范口径差异/开放决策集中列于 §9 待裁定项（`R1`～`R3`）。

## 验证

- **活体探针实测**：在系统临时目录跑完 `P1a_bogus`、`P1b_typed`、`P1c`、`P1d`、`P3a`、`P3c`、`P4a`、`P4b`、`P4c`、`P5` 全部 `jenny check` / `jenny run` 命令，临时目录已自动清理，仓库工作区无残留。
- **既有语料兼容核查**：扫描 `compiler/tests/` 全量 `Tapestry.toml` 夹具、`E0341-N1.jn`（单文件 `<main>` 的 64 位 FNV-1a 碰撞基线）、`E0504-P2`（包内相对子路径模块）与 `T29`（同 `[package].name` 不同路径包），确认设计对既有门禁零破坏（仅 `T29` 夹具若按 `R1` 选项 A 严格校验 `[modules]` 头需同步改 1 行测试夹具）。
- **补丁普查基线实测**：`python docs/tests/patch_census.py compiler` @ `d1bc7799` → `S=47, F=21, T=6, R=263, W=99, K=34, G=9`。
- **文档链接与范围检查**：运行 `node compiler/tools/docs_links.ts` 校验本任务新增/修改的 Markdown 文件零断链；`git status` 确认未触碰任何编译器源码、规范文件、生成物或测试语料。

## 没做 / 交接

- **按任务边界未做**：未修改 `compiler/`、`docs/design/specs/`、生成物或语料（实现归下游任务 `T-20261111-s2-1c-t3b-pkg-identity-impl`，由 `claude-code` 在本设计经 `claude-acceptance` 独立评审通过且 §9 `R1`～`R3` 裁定后执行）。
- **待评审与待裁定**：请 `claude-acceptance` 独立评审 [`docs/plan/s2_1c_t3_pkg_identity_design.md`](../../plan/s2_1c_t3_pkg_identity_design.md)，并请用户对设计卡 §9 的 `R1`、`R2`、`R3` 拍板。
