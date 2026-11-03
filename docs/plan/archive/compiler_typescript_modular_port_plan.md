# Jenny 编译器与 Spindle 工具链模块化 TypeScript 移植计划 (`compiler/src/`)

> **创建日期**：2026-10-18  
> **目标阶段**：`v0.2-alpha2` 编译器架构升级（Python 单文件巨石 $\rightarrow$ 模块化原生 TypeScript）  
> **关联文档**：[`AGENTS.md`](../../../AGENTS.md)、[`MEMORY.md`](../../../MEMORY.md)、[`compiler_de_magic_and_library_extraction_plan.md`](./compiler_de_magic_and_library_extraction_plan.md)

---

## 1. 背景与痛点分析

随着 Jenny 语言从 Stage 0 演进至 Stage 4 及 `v0.2-alpha2`：
* [`compiler/jenny-flow/jenny_flow.py`](../../../compiler/archive/python/jenny-flow/jenny_flow.py) 单文件已膨胀至 **5,326 行**（涵盖 AST 定义、`.jni` 蓝图解析、`.jn` 解析、`@spin` 元编程展开、零信任盲测隔离、`QF_LIA` 边界证明器、Stage 2~4 静态检查器、C99 表达式与函数代码生成、CAS 缓存驱动及 18 项变异测试）；
* [`compiler/spindle/spindle.py`](../../../compiler/archive/python/spindle/spindle.py) 单文件达 **1,568 行**（涵盖包清单解析、供应链审计、可达子图裁剪、霍尔逻辑语义版本校验、C 头文件自动桥接、`std.jnast` 打包与无损反编译）。

单文件超过 5,000 行严重影响了人类开发者的代码可读性、模块边界清晰度与 IDE 导航体验。同时，本机已配備 **Node.js `v24.15.0`**（内置原生 TypeScript 类型擦除执行引擎 `process.features.typescript === "strip"`），无需任何第三方打包器或 `node_modules` 依赖即可直接原生运行 `.ts` 模块。

---

## 2. 模块化目录与职责拆分方案 (`compiler/src/`)

遵循**“单文件不超过 650 行、按编译流水线阶段正交解耦、保留原有 `.py` 文件作为历史对照备份”**的原则，在 `compiler/src/` 下构建统一的 TypeScript 编译器与包管理器架构：

```text
compiler/
├── package.json                      # ESM 模块声明与快捷脚本 (Zero external npm dependencies)
├── tsconfig.json                     # TypeScript 严格模式与 Node 24 原生 erasableSyntaxOnly 配置
├── src/
│   ├── jenny.ts                      # 统一顶层 CLI 入口 (`node compiler/src/jenny.ts ...`)
│   ├── flow/                         # 核心编译器 (原 jenny_flow.py 拆分为 12 个正交模块)
│   │   ├── ast.ts                    # AST 核心接口、诊断结构与工厂函数 (~200 行)
│   │   ├── blueprint.ts              # .jni 双区蓝图提取、ABI 哈希与 .jn 骨架生成 (~450 行)
│   │   ├── parser.ts                 # .jn 实现解析器、头部切分与自动合成方法剥离 (~260 行)
│   │   ├── spin.ts                   # @spin/@apply 模式加载、过程式变参单态化与样板提炼 (~580 行)
│   │   ├── blind_audit.ts            # 零信任盲测剥离、E0905 硬编码审计与 RC1-RC3 架构师根因审计 (~280 行)
│   │   ├── bounds_prover.ts          # QF_LIA 边界完备性证明器 (E0711) 与 mask [...] 副作用阻断审计 (~240 行)
│   │   ├── checker.ts                # v2.0 语法门禁、Stage 2 内存/副作用、Stage 3 特征与 Stage 4 FFI 检查 (~520 行)
│   │   ├── codegen_expr.ts           # C99 类型映射、管道展开、具名参数与表达式降级 (~520 行)
│   │   ├── codegen_c99.ts            # C99 函数体生成、契约织入、RAII 析构与三轨闭包提升 (~580 行)
│   │   ├── codegen_harness.ts        # .jni ABI 头文件防火墙、@example 测试运行器与 --fuzz 套件生成 (~380 行)
│   │   ├── driver.ts                 # 跨模块 import 解析、CAS 缓存池与 clang 原生编译驱动 (~420 行)
│   │   ├── mutations.ts              # Stage 1 ~ Stage 4 全量 18 项故障变异注入测试套件 (~340 行)
│   │   └── cli.ts                    # jenny-flow CLI 入口 (~120 行)
│   └── spindle/                      # 白盒包管理器 (原 spindle.py 拆分为 5 个正交模块)
│       ├── manifest.ts               # Tapestry.toml / pkg.jni 解析、FNV-1a 哈希与 std 模块发现 (~260 行)
│       ├── audit_and_build.ts        # Phase 1-2: 依赖环检测、能力沙箱 (E0501-E0510)、按需裁剪与 context (~420 行)
│       ├── semver_and_lock.ts        # Phase 3-4: Tapestry.lock 双 Merkle 根、契约 SemVer (E0506-E0509) 与按需合成 (~360 行)
│       ├── bindgen_and_pack.ts       # C 头文件 bindgen-c、std-check 清单校验、.jnast 归档与无损反编译 (~480 行)
│       └── cli.ts                    # spindle CLI 入口 (~110 行)
```

---

## 3. 关键技术约束 (Node 24 Native TypeScript Rules)

1. **零外部依赖 (`Zero npm bloat`)**：仅使用 Node.js 内置标准库（`node:fs`, `node:path`, `node:crypto`, `node:child_process`, `node:url`），无需安装庞大的 `node_modules` 即可通过 `node compiler/src/flow/cli.ts` 直接运行。
2. **遵循 `erasableSyntaxOnly` 规范**：
   * 使用 `interface` 与 `type` 声明类型；
   * 显式区分类型导入 `import type { ... } from "./ast.ts"` 与值导入 `import { ... } from "./ast.ts"`；
   * 不使用 TypeScript 非擦除语法（如 `enum` 或构造函数 `public` 参数属性）。
3. **100% 行为与哈希等价**：
   * `jni_abi_hash`、C99 生成代码、JSON 诊断格式与 Python 版保持 100% 兼容；
   * 原有 `compiler/jenny-flow/jenny_flow.py`、`compiler/spindle/spindle.py` 与 `compiler/jenny-nano/jenny_nano.py` 原样保留作为历史参考与对照基线。

---

## 4. 准出验收指标 (Gate Criteria)

1. `node compiler/src/flow/cli.ts --mutate`：**40/40** 模块（`B01`~`B25` + `STD01`~`STD15`）100% 编译通过，**79/79** `@example` 通过，**18/18** 语言级故障变异（Stage 1~4）100% 拦截。
2. `node compiler/src/flow/cli.ts --fuzz`：**40/40** 模块共 **33,380** 次契约性质与有状态容器 Fuzzing 100% 通过，`active_boxes_leaked == 0`。
3. `node compiler/src/spindle/cli.ts mutate` / `audit` / `semver-check` / `bindgen-c` / `pack` / `decompile` / `std-check`：全部子命令 100% 通过（**6/6** 供应链变异拦截、**4/4** SemVer 破坏性升级拦截、**15/15** 模块 `.jnast` 无损反编译往返等价）。
