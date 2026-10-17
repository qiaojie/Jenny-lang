# `jennyc` Compiler & Verification Suite (`compiler/`)

本目录存放 **Spinning Jenny (`Jenny`)** 编译器与契约验证工具链源码。

遵循 [《渐进式实证演进方案》](file:///f:/projects/jenny/docs/design/%E6%BC%94%E8%BF%9B%E8%B7%AF%E7%BA%BF%E4%B8%8E%E6%9C%80%E5%B0%8F%E9%AA%8C%E8%AF%81%E9%9B%86.md)，编译器按以下阶段迭代构建：
* **`jenny-nano/` (Stage 0 - v0.1)**：最小可行契约核验证器（解析 `.jni` 原生 Markdown 契约块与 `.jn` 实现，自动织入 `requires/ensures/invariant` 并转译为标准 C99 调用 `clang` 执行 `@example` 沙箱测试，输出 `--ai-json` 诊断）。
* **`jenny-mir/` (Stage 1~2 - v0.2~v0.3)**：三层错误截断（`T!`）与双轨内存/三态参数模式（`x: T` / `mut` / `own`）静态检查器。
* **`jenny-spin/` (Stage 3 - v0.4)**：编译期确定性字节码虚拟机（Meta-VM）与 `.spun/` 白盒代码展开器。
* **`jenny-backend/` (Stage 4 - v0.5~v1.0)**：内置 `libclang` C 互操作、LLVM 原生后端与 WebAssembly（Linear Memory + WasmGC）双后端。
