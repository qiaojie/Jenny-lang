# `Jenny-Bench-25` 量化实证评测实验室 (`benchmarks/`)

本目录用于执行 [《模块十一：PL-LLM 联合演进与量化实证工程》](../docs/design/specs/11_llm_codesign_and_empirical_training.md) 与 [《渐进式实证演进方案与最小验证集》](../docs/design/演进路线与最小验证集.md) 中定义的 25 模块实证评测（`B01` ~ `B25`，共 75 个 `.jni` / `.jn` / `.rs` 源码文件）：

* **`seed_10/` (`B01` ~ `B10`)**：10 个核心系统与业务微基准（环形缓冲区、HTTP 解析、AST 求值、TTL 缓存、订单管线、日志聚合、音频归一化、存储装饰器、订单状态机、并发聚合）。
* **`stage1_flow/` (`B11` ~ `B12`)**：4 层调用链三层错误截断（`B11_layered_gateway`）与流式管道 `|>` / `guard`（`B12_stream_pipeline`）。
* **`stage2_mem/` (`B13` ~ `B17`, `Mem-Bench-5`)**：5 道双轨内存与借用检查基准（`*PcmFrame`、自动栈视图 `HttpRequestView`、`Arena` AST、`^LruNode` 双向链表、结构体字段借用分裂）。
* **`stage3_spin/` (`B18` ~ `B21`, `Spin-Bench-4`)**：`delegate` 委托与 `@spin` / `@apply` 白盒代码生成（状态机、二进制协议、CRUD 服务）。
* **`stage4_native/` (`B22` ~ `B25`)**：零胶水 C FFI CRC32（`B22`）、Arena JSON 分词器（`B23`）、全栈 KV 存储引擎（`B24`）与三轨闭包生命期（`B25`）。
* **`eval/`**：自动化量化指标测量工具（[`measure_tokens.py`](./eval/measure_tokens.py)、[`llm_eval_harness.py`](./eval/llm_eval_harness.py) 与语法速查卡 [`jenny_syntax_card.md`](./eval/jenny_syntax_card.md)）。
