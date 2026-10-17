# `jenny` 编译器与验证工具链 (`compiler/`)

本目录存放 **Spinning Jenny (`Jenny v0.1.0`)** 原型编译器、双轨内存检查器、`@spin` 白盒展开器、C99 运行时头文件与四层契约验证工具链源码：

* **`jenny-nano/` (`v0.1.0-alpha1` Stage 0 最小契约核)**：
  * 解析 `.jni` 原生 Markdown 契约块与 `.jn` 实现，自动织入 `requires/ensures/invariant` 并转译为标准 C99 调用 `clang` 执行 `@example` 沙箱测试，包含 Stage 0 的 11 项运行时契约故障注入回归套件（`python compiler/jenny-nano/jenny_nano.py --mutate`）。
* **`jenny-flow/` (`v0.1.0` 完整 AST $\rightarrow$ C99 原生编译器与运行时)**：
  * **`jenny_rt.h`**：C99 运行时头文件，提供 16 字节双寄存器内联 `JnAnyError`、16 槽位线程局部错误轨迹环、原生独占堆 `*T`（`jn_box_alloc`/`jn_box_free`）、区域池 `JnArena`（`*in(arena) T`）、托管句柄 `^T` 原型及三轨闭包描述符（`JnClosure`, `JnBoxClosure`, `JnGcClosure`）。
  * **`jenny_flow.py`**：完整 AST 解析器、三态参数与双轨内存/效应静态检查器（`E0101`~`E0403`）、`@spin` 白盒代码展开器（`.spun/*.spun.jn`）、C99 原生后端（`.jenny-cache/`）、`.jni` ABI 防火墙（`jni_abi_hash`）、`--fuzz` 契约模糊测试与 `--mutate` 故障注入回归运行器。
