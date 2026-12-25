# v0.1.0 verification

Run `node --test` with Node.js 22 or later. No external packages are needed. To include the trusted application suite, set HELLO_ME_DIR to its root before running tests. Tests use simulated responses and temporary loopback HTTP. No real model or tunnel credentials are needed.

| Check | Result on the development host |
|---|---|
| Standalone Node tests | 8 passed, 1 optional integration skipped |
| Tests with the private checkout | 9 passed, including all 100 cases and 300 ordered simulated completions |
| Independent MCP Python SDK 1.29.0 client | Initialized stdio protocol 2025-11-25, discovered 10 tools and exercised both chat modes, the full batch, polling, final-page retrieval and diagnostics against a temporary mock server |
| Foreground launcher | Tested in a Linux pseudo-terminal with a fake tunnel executable and local mock HTTP. The key stayed hidden and the prior connection settings were overridden in the child environment |
| Actual Windows client, hosted tunnel, ChatGPT plugin and live model | Pending operator installation and smoke test |

The integration checks cover the application’s message builder and response acceptance rules. They do not establish the quality or latency of any live model. For acceptance require a valid model ID, the expected private suite fingerprint, one complete three-turn smoke case and a human review of the retrieved responses before interpreting diagnostics.
