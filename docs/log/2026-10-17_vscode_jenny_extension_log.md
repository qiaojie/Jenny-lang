# Jenny VS Code / Antigravity 插件与 `.jni` 蓝图渲染开发日志

> **日期**：2026-10-17  
> **关联计划**：[`docs/plan/vscode_jenny_extension_plan.md`](../plan/archive/vscode_jenny_extension_plan.md)  
> **关联验收报告**：[`docs/tests/archive/vscode_jenny_extension_report.md`](../tests/archive/vscode_jenny_extension_report.md)

---

## 1. 关键架构决策：为什么 `.jni` 关联 `markdown` + TextMate 注入是最优解？

在为 `.jni`（Literate Blueprint，文学化架构蓝图）设计 IDE 支持时，存在两种候选方案：
1. **方案 A（独立语言 ID `jenny-interface`）**：将 `.jni` 注册为一门全新的语言 ID。
   * **缺点**：会丢失 VS Code 内置的 `Markdown: Open Preview to the Side` 实时预览、Markdown 标题大纲（Outline）、表格格式化以及用户已安装的第三方 Markdown 增强插件（如 Mermaid 图表预览、Markdown All in One）。
2. **方案 B（`.jni` 映射为 `markdown` + `L:text.html.markdown` 语法注入 + 针对 `.jni` 的专属 CodeLens/LSP 激活）**：
   * **优点**：
     * **100% 复用生态**：所有 Markdown 渲染插件与内置预览器原生认识 `.jni`；
     * **代码块精准高亮**：通过 `syntaxes/jenny-markdown.tmLanguage.json` 向 `text.html.markdown` 注入 `source.jenny` 语法，使得 `.jni` 和普通 `.md` 文档中的 ```` ```jenny ```` 围栏块均获得完整的契约与类型高亮；
     * **专属交互不打折**：在 `extension.js` 中通过 `{ language: "markdown", pattern: "**/*.jni" }` 精准挂载 CodeLens、Hover 与 `--ai-json` 诊断，不会干扰普通 `.md` 文档。

最终我们拍板采用 **方案 B**，同时将 `.jn` 与 `.spun.jn` 映射为独立语言 ID `jenny`。

---

## 2. 开发过程与问题修复记录

### 2.1 `jenny_flow.py` 新增毫秒级 `--check-only` 与单文件 CLI 接口
* **背景**：此前 `jenny_flow.py` 每次运行都会遍历全部 12 个基准模块并调用 Clang 编译 `.exe`，耗时约 `1.2s`，不适合在 IDE 保存或按键防抖时高频调用。
* **实现**：
  * 在 [`compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py) 中新增 `check_single_file(file_path, custom_text)` 与 `check_only=True` 模式，仅执行词法/语法/三态借用/契约全路径静态分析（耗时 `< 15ms`）；
  * 新增三个 CLI 参数供 IDE 插件与外部工具调用：
    * `--check-file <path>`：输出单文件 JSON 诊断与符号列表；
    * `--run-file <path>`：仅编译并执行当前文件所属模块的 `@example` 沙箱测试；
    * `--skeleton <path>`：从 `.jni` 蓝图直接向标准输出打印 `.jn` 实现骨架。

### 2.2 修复编辑器半成品代码触发的蓝图解析异常
* **问题复现**：在对 [`tools/vscode-jenny/server/jenny_lsp.py`](../../tools/vscode-jenny/server/jenny_lsp.py) 进行 JSON-RPC 2.0 `textDocument/didChange` 流式编辑测试时，当向 `.jni` 注入非法签名 `pub fn is_empty(&self)` 时，`parse_jni_blueprint` 抛出了 `ValueError: Cannot parse fn signature in .jni`，导致 LSP 进程中断。
* **修复方案**：在 `check_single_file` 中将 `parse_jni_blueprint(text)` 包装在异常捕获块内——若用户在编辑过程中写出不完整或非法的函数签名，优先返回 `E0101`/`E0102` 精确行号诊断或降级为 `E0105_JNI_PARSE_ERROR` 诊断，确保 LSP 服务端 100% 稳定常驻。

### 2.3 本机多 IDE 扩展目录同步部署
* 检测到本机同时存在 `.vscode/extensions`、`.antigravity-ide/extensions` 与 `.antigravity/extensions` 三个扩展目录，已将 `tools/vscode-jenny` 同步安装为 `jenny-lang.vscode-jenny-0.2.0`，无需依赖外网 Marketplace 即可在重载窗口后立即生效。
