# T-20261111-s2-1c-t3a-pkg-identity-design：跨包模块身份键（`D60`）结构设计卡

- **日期**：2026-11-11
- **执行 Agent**：`antigravity`
- **分支**：`develop`（基线 `d1bc7799`；v1 设计卡 `217540e5` → 第 1 轮评审 `fecfb76c` → v2 修订 `f322d0fd` → 第 2 轮评审通过 `d4aaeac6` → **v2.1 增补 `R3` 选项 C `ef91e9ac`**）
- **状态**：v2 已获 `claude-acceptance` 第 2 轮评审通过（`d4aaeac6`）；v2.1 已按用户指示增补 `R3` 选项 C，待用户裁定 `R1`～`R5`

## 做了什么

1. **基线全量定位与活体探针复现（`HEAD = d1bc7799`）**：
   - 通读 [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)、已拍板提案 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)、[`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2、[`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)、前序 [`s2_1b_4_d56_type_identity_design.md`](../../plan/archive/s2_1b_4_d56_type_identity_design.md) 以及编译器模块装载、名字解析、类型检查、借用分析、效果推导、JS 后端相关源码。
   - 在临时目录上用 `node compiler/src/jenny.ts check|run` 实测复现了 6 组基线故障并记入设计卡 §1.2：
     - `P1a_bogus`：本地路径依赖在 `[dependencies]` 设局部别名（如 `acme_json`）且内部写 `module json` 时，`ModulePaths` 误判为未装载外部模块（`unloaded`），调用不存在函数 `acme_json.nonexistent_fn(123, true)` 竟零诊断通过；
     - `P1b_typed` / `P1c`：两依赖包同写 `module json` 时，`jenny run` 分别因别名失配报 `[READ_UNINIT]` 或因 `gen.ts` 结构体表覆盖报 `构造不完整：缺字段 b`；
     - `P1d`：菱形依赖同模块名 `json` 下，将 `@acme/json` 的 `Value { a: i64 }` 传给期望 `@simd/json` 之 `Value { b: bool }` 的形参，`jenny check` 零诊断放行；
     - `P3a` / `P3c`：未在当前包 `[dependencies]` 声明的传递依赖 `import leaf` 以及绕过局部别名直接 `import json` 均零诊断放行；
     - `P4a` / `P4b` / `P4c`：同包双文件声明 `module app.dup`、`Tapestry.toml` `[modules]` 重复键均零诊断放行，配对 `.jni`/`.jn` 顶部 `module` 不一致被静默覆盖后误报 `E0347`；
     - `P5`：跨包同名 `module json` 欺骗 `checkOrphanImpls` 的 `declOwner`，导致孤儿规则 `E0513` 完全漏报。
2. **完成结构设计卡 [`docs/plan/archive/s2_1c_t3_pkg_identity_design.md`](../../plan/archive/s2_1c_t3_pkg_identity_design.md)**：
   - 严格落实 [`s2_1_retrospective_and_improvement_draft.md`](../../plan/archive/s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 2 条的四要素：
     1) **基线与可复现实验**（§1）；
     2) **全管线消费方逐段核查**（§3，覆盖 `core/ast.ts`、`package.ts`、`stamp_package.ts`、`module_paths.ts`、`resolver.ts`、`type_names.ts`、`decl_check.ts`、`type_id.ts`、`sema/check.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`effect_inferencer.ts`、`check_file.ts`、`skip_gate.ts`、`gen.ts`、`jenny.ts`）；
     3) **全仓身份构造与浅拷贝 Grep 清单**（§4，定位 6 处必改站点 `C1`～`C6`，含 `decl_check.ts:5962`、`borrow_cfg/build.ts:220` 残留 `r.member.modPath` 与 `gen.ts:90` `dictTmpl` 剥离 `declKey` 的隐患）；
     4) **逐条编号的 Fail-Closed 防线 `FC-1`～`FC-7`**（§5，封死一切未声明包根或已装载路径包向 `unloaded`/`external` 回退的通道）。
   - 给出 `T3b` 三批提交与配对同构探针设计（§6）、与并行任务 `T4` 的重叠文件漂移提示表（§7）、`patch_census.py` 实测基线与目标值（§8），并将 3 项规范口径差异/开放决策集中列于 §9 待裁定项（`R1`～`R3`）。
3. **按第 1 轮独立评审报告修订设计卡至 v2（`f322d0fd`）**：
   - 对照 [`2026-11-11_s2_1c_t1_t2_t3a_acceptance.md`](../../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md) §3 的 4 项 Major（`T3a-M1`～`M4`）与 4 项 Minor（`T3a-m1`～`m4`）逐处核对源码与规范原行并闭环修订，文末新增 `附录 R` 处置对照表：
     - **`T3a-M1`**：重新核对并逐字更正 `decl_check.ts:5962`（`hostNameOf`，`C2`）、`borrow_cfg/build.ts:220`（`opaquePath`，`C3`）、`package.ts:822–826`（`declOwner`，`C6`）三处源码引文与替换写法（`C2`/`C3` 仅将 `r.member.modPath` 替换为 `r.member.modKey`；`C6` `:822` 已是 `lastIndexOf(":")` 无需改，仅改 `:826` 的 `pkg.byPath.get(mod)` 为 `pkg.moduleByKey.get(mod)`）。
     - **`T3a-M2`**：摒弃 `gen.ts` `ident` 追加 32 位哈希的非严格单射写法，改为可逆前缀码逐字符转义（`[A-Za-z0-9]` 原样，`_` → `__`，其余 UTF-16 码元 → `_x<4hex>_`），并在 §5 新增防线 **`FC-8`**（`gen.ts` 生成期维护 `emittedJsIdents: Map<string, string>` 校验零重名）。
     - **`T3a-M3`**：补核 `surface/02` §4.3/§4.5、`P-13` §2.5/§4 与 `package.ts:703–712` 对内置 `std` 的差异，实测扫描全仓 `compiler/tests/` 统计出 **53 个**未写 `[dependencies].std` 却使用 `import std.*` 的语料夹具目录，在 §9 新增待裁定项 **`R4`**。
     - **`T3a-M4`**：将 §7 扩充为覆盖 `T2`、`T4`、`T5` 的漂移与范围交集全表；在 §3 与 `FC-6` 补入 `skip_gate.ts` 的 `unitHasUnloadedImport` 须同步接入每包 `PackageScope`；在 §9 新增 **`R5`** 明确 `D66` 在 `T5` 与 `T3b` 之间的串行演进切分。
     - **`T3a-m1`～`m4`**：依赖别名与 `"std"` / 本包模块名冲突改为 `loadPackage` 显式排他硬报 `E0514`（`FC-4` ②）；§6.2 补齐同源菱形汇聚正例、同名 `error` 运行期隔离、`dyn`/`try_as` 隔离 3 组探针；§2.5 明确 `?` 未装载键剥除 `<callerPkgId>::` 防止绝对路径外泄；§2.2 与 `FC-5` ① 补 `stampModuleIdentity` 同值幂等与异值断言，并更正 `R1` 中 `P-13` L82、`next/08` L126 行号与 `R3` 选项 B 取舍说明。
4. **按用户指示增补 §9 `R3` 选项 C（v2.1，`ef91e9ac`）**：
   - 在设计卡 §9 `R3` 新增**选项 C（基于显式 `[workspace]` 项目根相对路径，单包缺省退回入口包根）**，明确 `Tapestry.toml` 可选 `[workspace]` 锚点表段规则、向上查找 `project_root` 的确定性算法（不依赖 `cwd` 或 `.git`）及 `typeid<T>()` 散列键相对归一规则，并同步对齐 §3 中 `package.ts` 与 `sema/type_id.ts` 触点说明。

## 验证

- **活体探针实测**：在系统临时目录跑完 `P1a_bogus`、`P1b_typed`、`P1c`、`P1d`、`P3a`、`P3c`、`P4a`、`P4b`、`P4c`、`P5` 全部 `jenny check` / `jenny run` 命令，临时目录已自动清理，仓库工作区无残留。
- **既有语料兼容与 `std` 夹具普查**：扫描 `compiler/tests/` 全量 `Tapestry.toml` 夹具（实测统计 **53 个**未声明 `[dependencies].std` 而直接 `import std.*` 的 `spec_corpus` 夹具目录）、`E0341-N1.jn`、`E0504-P2` 与 `T29`；重新逐行核对 `decl_check.ts`、`borrow_cfg/build.ts`、`package.ts`、`module_paths.ts`、`gen.ts`、`jrt.ts` 及对应规范行号。
- **补丁普查基线实测**：`python docs/tests/patch_census.py compiler` @ `d1bc7799` → `S=47, F=21, T=6, R=263, W=99, K=34, G=9`。
- **文档链接与范围检查**：v2 修订后复跑 `node compiler/tools/docs_links.ts`，确认本任务修改的 3 份 Markdown 文档零断链、无 `file://` 残留；`git status` 确认未触碰任何编译器源码、规范文件、生成物或测试语料。

## 没做 / 交接

- **按任务边界未做**：未修改 `compiler/`、`docs/design/specs/`、生成物或语料（实现归下游任务 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](../../handoff/T-20261111-s2-1c-t3b-pkg-identity-impl.md)，由 `claude-code` 在本设计 v2 经 `claude-acceptance` 独立复评通过且 §9 `R1`～`R5` 裁定后执行）。
- **待复评与待裁定**：请 `claude-acceptance` 复评 [`docs/plan/archive/s2_1c_t3_pkg_identity_design.md`](../../plan/archive/s2_1c_t3_pkg_identity_design.md) v2（`f322d0fd`），并请用户对设计卡 §9 的 5 项待裁定项 `R1`～`R5` 拍板。
