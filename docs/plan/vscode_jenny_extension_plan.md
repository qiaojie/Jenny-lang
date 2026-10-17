# Jenny VS Code / Antigravity 插件与 `.jni` 文学化蓝图渲染计划 (`vscode-jenny v0.2`)

> **状态**：✅ 已完成  
> **创建日期**：2026-10-17  
> **所属阶段**：工具链与 IDE 开发者体验增强（插入任务，衔接 Stage 1 与 Stage 2）  
> **关联规范**：
> * [《模块九：文学化架构蓝图 (.jni) 与一等公民契约系统》](../design/specs/09_literate_blueprint_and_contracts.md)
> * [《模块八：C 互操作、Wasm 与工程生态》](../design/specs/08_c_interop_wasm_and_ecosystem.md)

---

## 1. 背景与痛点分析

在完成 Stage 0 (`Jenny-Nano`) 与 Stage 1 (`Jenny-Flow`) 的 12 个基准模块后，仓库内已有大量 `.jni`（文学化架构蓝图）与 `.jn`（实现代码）文件。但在默认配置的 VS Code / Antigravity IDE 中存在三大体验断点：
1. **`.jni` 无法被识别为 Markdown**：打开 `.jni` 文件时既没有 Markdown 标题/列表高亮，也无法直接调用内置的 `Markdown: Open Preview to the Side` 渲染蓝图。
2. **```` ```jenny ```` 围栏代码块与 `.jn` 文件无语法高亮**：无论是 `.jni` 和 `docs/design/specs/*.md` 中的 ```` ```jenny ```` 代码块，还是独立的 `.jn` 源码文件，均显示为纯白文本，契约关键字（`requires` / `ensures` / `invariant` / `old` / `result` / `@example`）与三态修饰符（`mut` / `own`）缺乏视觉区分。
3. **缺少实时契约诊断与一键验证入口**：编辑器内无法直接看到 `jenny_flow.py --ai-json` 的静态契约/语法诊断（如 `E0101` 禁用 `&`、`E0102` 禁用 `let`、`E0108` 漏更新契约字段），也无法一键点击运行 `@example` 沙箱测试或生成 `.jn` 骨架。

---

## 2. 核心设计目标与架构拆分

我们采用 **“工作区零配置关联 + 原生插件语法注入 + 轻量级 LSP 诊断与 CodeLens”** 三层架构，一站式打通 `.jni` 与 `.jn` 的编辑、预览与验证体验：

```mermaid
flowchart LR
    subgraph Layer1["Layer 1: 工作区关联 (.vscode/settings.json)"]
        A["*.jni -> markdown"] --> B["原生支持 Markdown 预览 / 大纲 / 表格渲染"]
    end
    subgraph Layer2["Layer 2: TextMate 语法高亮与 Markdown 注入"]
        C["syntaxes/jenny.tmLanguage.json"] --> D[".jn 源文件语法高亮"]
        E["syntaxes/jenny-markdown.tmLanguage.json"] --> F[".jni 与 .md 内 ```jenny 代码块高亮"]
    end
    subgraph Layer3["Layer 3: LSP 实时诊断与交互式 CodeLens"]
        G["extension.js + jenny_lsp.py"] --> H["保存/编辑时调用 jenny_flow.py --ai-json 渲染波浪线"]
        G --> I["CodeLens: ▶ Run @example Tests | 🦴 Generate .jn Skeleton"]
    end
```

### 2.1 Layer 1：工作区级 `.jni` Markdown 映射 (`.vscode/settings.json`)
* 在仓库根目录配置 `.vscode/settings.json`：
  * `"files.associations": { "*.jni": "markdown" }`：让 VS Code 原生 Markdown 渲染器及所有第三方 Markdown 插件（如 Markdown All in One、Markdown Preview Enhanced）直接认识 `.jni`，支持侧边栏实时预览（`Ctrl+K V`）与文档大纲（Outline）。

### 2.2 Layer 2：Jenny v2.0 语法高亮与 Markdown 代码块注入 (`tools/vscode-jenny/syntaxes/`)
1. **`.jn` 语言定义 (`jenny.tmLanguage.json`)**：
   * **契约与规范原语（高优先级醒目着色）**：`requires`, `ensures`, `invariant`, `old`, `result`, `effects`
   * **编译期元编程与测试注解**：`@spin`, `@example`, `@apply`, `@repr`, `@export`, `@operator`, `@scoped`
   * **三态参数与所有权修饰符**：`mut`, `own`, `self`
   * **声明与控制流关键字**：`module`, `pub`, `pkg`, `import`, `fn`, `iter`, `val`, `var`, `struct`, `enum`, `trait`, `impl`, `delegate`, `match`, `guard`, `else`, `is`, `if`, `for`, `in`, `while`, `return`, `raise`, `catch`, `as`
   * **类型与双轨内存符号**：`i8`~`i64`, `u8`~`u64`, `f32`, `f64`, `bool`, `str`, `String`, `usize`, `void`, `AnyError`, 以及 `|>`, `??`, `?`, `!`, `->`, `=>`
   * **反模式高亮警示 (`invalid.illegal.jenny`)**：对源码中误写的 `&self`、`&mut` 或独立 `let ` 给予醒目的错误高亮提示。
2. **Markdown 围栏代码块注入 (`jenny-markdown.tmLanguage.json`)**：
   * 使用 TextMate `injectionSelector: "L:text.html.markdown"`，自动拦截所有 `.jni` 与 `.md` 文件中的 ```` ```jenny ```` 和 ```` ```jn ```` 围栏代码块，将 `source.jenny` 语法规则无缝注入到 Markdown 编辑器中。
3. **Markdown Preview 样式增强 (`media/jenny-preview.css`)**：
   * 通过 `markdown.previewStyles` 贡献点，为 `.jni` 的 Markdown 预览窗口提供契约块专属视觉边框与徽章样式。

### 2.3 Layer 3：实时诊断与 CodeLens 交互扩展 (`tools/vscode-jenny/extension.js` & `server/jenny_lsp.py`)
1. **实时 `--ai-json` 诊断桥接**：
   * 当用户在 IDE 中打开或保存 `.jni` / `.jn` 文件时，插件后台调用 `compiler/jenny-flow/jenny_flow.py <jni> <jn> --ai-json`（无需启动 GCC 编译二进制，仅执行毫秒级语法、类型与契约静态检查 `--check-only` 模式），将返回的 `E0101` ~ `E0108` / `W0103` 映射为 VS Code 原生 `Diagnostic` 波浪线，并在 Hover 浮窗中展示 `hint` 与 `fix_suggestion`。
2. **CodeLens 快捷动作条**：
   * 在 `.jni` 的 ```` ```jenny ```` 块上方自动显示：
     * `$(play) Run Jenny @example Contract Tests`：一键编译并运行当前模块的 `@example` 沙箱验收测试，在右下角通知栏与 Output 面板展示通过详情。
     * `$(symbol-interface) Generate/Sync .jn Skeleton`：一键调用 `jenny_flow.py skeleton` 生成或查看 `.jn` 实现骨架。
     * `$(open-preview) Preview .jni Blueprint`：一键在右侧分栏打开 `.jni` 的文学化蓝图渲染视图。
3. **标准 JSON-RPC LSP 服务端 (`tools/vscode-jenny/server/jenny_lsp.py`)**：
   * 同时提供一个零外部依赖（纯 Python 标准库实现 `Content-Length` JSON-RPC 2.0 协议）的独立 LSP Server 脚本，支持 `textDocument/didOpen`、`textDocument/didSave`、`textDocument/hover`、`textDocument/documentSymbol` 与 `textDocument/publishDiagnostics`，方便未来接入 Neovim / Zed / Helix 等任何支持 LSP 的编辑器。

---

## 3. 交付物清单与准出验收标准

| 编号 | 交付物路径 | 说明 |
| :--- | :--- | :--- |
| **D1** | `.vscode/settings.json` & `.vscode/extensions.json` | 工作区 `.jni -> markdown` 自动映射与推荐插件配置 |
| **D2** | `compiler/jenny-flow/jenny_flow.py` (`--check-only` 模式) | 支持毫秒级仅前端静态契约/语法检查（免调用 GCC）并输出 `--ai-json`，供 IDE 实时诊断调用 |
| **D3** | `tools/vscode-jenny/` | 完整 VS Code / Antigravity 扩展包（含 `package.json`、TextMate 语法定义、Markdown 注入、`extension.js`、预览 CSS） |
| **D4** | `tools/vscode-jenny/server/jenny_lsp.py` | 零依赖标准 JSON-RPC 2.0 Language Server（支持 Diagnostics、Hover、DocumentSymbol） |
| **D5** | 本机 IDE 自动安装与自动化测试验收 | 自动同步安装至本机 `.vscode/extensions` 与 `.antigravity*/extensions`，并通过自动化脚本验证语法高亮规则、LSP JSON-RPC 协议交互与 `--check-only` 诊断闭环 |
