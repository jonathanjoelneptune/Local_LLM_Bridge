# Local LLM Bridge v0.2.16

A private, single-operator MCP server for LM Studio. Run it on the computer hosting the model. It uses Node.js 22 or later, has no npm dependencies and opens no inbound port. The OpenAI tunnel client supervises the bridge over standard input and output. The MCP bridge talks to a single model on IPv4 loopback. Separate phone gateways can optionally send confirmed readings to OpenAI with a dedicated Astra key.

The public project includes a three-conversation demo. An optional trusted Hello, Me. checkout supplies the separate 400-conversation evaluation, including the actual companion message builder and response validation. Those private files stay outside this repository.

## Windows supervisor · one-time opt-in

After an ordinary setup with saved credentials, quit the launcher with Q. Update Local_LLM_Bridge on main and double-click **Enable Automatic Updates.cmd**. Trusting automatic releases lets code from both configured repositories run under your Windows account. This mode stores local fictional test checkpoints. Keep LM Studio running. Check for READY, model qwen3.5-9b, 400 scenarios and the fingerprint listed in release.json. Afterward the existing Start Hello Me shortcut remembers this choice. The supervisor stays in its console while the preview apps and tunnel restart.

- D shows status, current ranges and recent history. O opens the app. U checks immediately and retries a held release. R retries services. Q stops the launcher's services. A disables updates and restores manual mode on next launch.
- S toggles an optional minimized shortcut in your own Windows Startup folder. It runs at sign-in, not at machine boot. Toggle S off before disabling the supervisor if you no longer want sign-in startup. No administrator access or system service is required.
- Every two minutes while idle, the supervisor checks the two named GitHub origins on clean main branches. The bridge main tip must have a subject starting with `[hello-me-release] ` and a release.json with an exact Hello Me commit reachable from main, the expected fingerprint, model and case count. Publish these together after testing. Ordinary pushes do not trigger execution. This trusts maintainers who can publish to bridge main and does not independently verify release signatures.
- The supervisor waits for bridge work, acquires its activity lock, stops only its own services, fast-forwards each checkout, starts a new desktop worker and verifies the four preview home pages, advertised model, suite and tunnel readiness. This does not prove inference quality. It leaves LM Studio and unrelated processes alone. Avoid running independent Studio batches during upgrades. Updated supervisor code takes effect on next full launch.
- A failed launch rolls back the two clean checkouts using Git reset --keep only at the expected commits. Changed files or unexpected heads block rollback. A transaction journal supports interrupted upgrades. A held release is skipped until U or a different release. Check the console if an update pauses. Existing independently started previews must be closed by their owner before supervised launch.
- Managed state is in `%LOCALAPPDATA%\LocalLLMBridge\supervisor`. It stores the most recent fictional evaluation group, including accepted replies and diagnostics, and up to 60 range summaries in local JSON. The latest nine summaries are available through llm_status. Anyone with access to these files can read them. Use only fictional scenarios. No free chat, raw rejected replies, runtime keys or participant journal data belong there. To clear history while stopped, remove evaluation.json and history.json. Do not remove an unfinished transaction file.
- On the next managed MCP connection an interrupted evaluation resumes at the first unfinished case with the same IDs, suite fingerprint and model. An in-flight case can be replayed. Cancellation is final. No automatic replay across revisions. New evaluations require a start_evaluation request. Keep the launcher open. A tunnel reconnect does not restart a ChatGPT turn.

## Paired evaluation

Use **Compare models.cmd** instead of the ordinary shortcut for a comparison session. Quit the existing launcher first. With exactly one alternate chat model in LM Studio, comparison mode selects it automatically and displays its ID. Otherwise set LLM_COMPARE_MODEL to a specific installed alternate model before starting. LM Studio may load that model into memory. The normal Windows shortcut remains single-model with no override set.

Only fictional private evaluations use both models. Start with first=1 and count=1 for a smoke test on each. Omit count for all cases. A group runs serially with up to eight jobs, each covering up to 100 cases. Save results before starting another group. Use related_jobs in the start response or llm_status to see all IDs. Job offsets are local to each job. Compare only matching ranges. Cancellation applies to the group. The original 100-case suite remains compatible. The desktop app and direct chat still use the primary model.

## Windows quick start for Hello Me

Open **Start Hello Me.cmd** in File Explorer. The first launch asks for your dedicated tunnel ID and restricted runtime key in a separate Windows window. Check the desktop shortcut option and choose **Save and start**. On later launches open **Start Hello Me** on your desktop. Keep the service window open. No pasted PowerShell commands, script policy changes or npm install are needed after installation.

Use Node.js 22.13 or later, Windows PowerShell 5.1, a trusted checkout of each project, and LM Studio with qwen3.5-9b already installed. The default layout has Local_LLM_Bridge, hello-me and TunnelClient side by side under one directory. Use simple paths without spaces for the checkouts. Configure a dedicated tunnel and plugin as described below once. The launcher enables chat and the private evaluation suite for that plugin.

- Starts Studio (4173), Vault (4174), Releases (4175) and Mobile (4176) separately on loopback. Opens the mobile preview. Reuses a preview with a matching home page. An existing preview keeps its own model settings.
- Checks LM Studio on 1234. If offline, tries the installed lms CLI to start the daemon and loopback server. If the model is missing, tries to load the installed model. This does not download models. If automatic launch fails, start Local Server in LM Studio, then press R.
- Checks the model listing, prints the suite revision and size, runs tunnel diagnostics and waits for readiness on 8097. A healthy listener already on 8097 is left alone. That alone cannot identify the running suite. Check llm_status from ChatGPT before testing.
- O reopens the mobile preview. R retries startup. C edits credentials while disconnected. Q stops the launcher's previews and tunnel. Existing services and LM Studio stay running. Let evaluations finish before stopping. Manual-mode jobs live only in the bridge process.
- To refresh after code changes, quit the launcher, update the two trusted checkouts, then launch again. This is the default until you enable the supervisor.

Windows stores the tunnel ID and an encrypted password in %LOCALAPPDATA%\LocalLLMBridge\hello-me.xml using Export-Clixml with Windows DPAPI. Treat this as private. Programs running as your Windows account can access it. The key passes through local process memory and the tunnel environment. The bridge removes control-plane variables before loading the suite. Do not share the file or enter credentials into a terminal prompt. With the launcher stopped, delete that file to forget the profile or repeat first-time setup. Revoke the key on Platform if exposed. The launcher does not need your LM Studio password with the default local setup.

Optional overrides are HELLO_ME_DIR, TUNNEL_CLIENT_EXE, LMS_EXE, LLM_MODEL and LLM_PORT. Choose only trusted binaries. The standard launcher assumes the Hello Me preview can reach LM Studio without a bearer token. It does not provision authentication for preview services.

## Windows quick start

1. Install [Node.js](https://nodejs.org/), [Git](https://git-scm.com/) and the [official tunnel client](https://github.com/openai/tunnel-client/releases/latest). Keep the tunnel client binary outside this checkout. If it is already installed, reuse the executable.
2. Start LM Studio, load the chat model and start the local server. The defaults are `qwen3.5-9b` and port `1234`. Leave LAN access and CORS off. This uses LM Studio's OpenAI-compatible endpoints. No model-side MCP integration is needed.
3. Clone this project. Use simple paths without spaces. Adjust the drive if needed.

```powershell
Set-Location E:\Projects
git clone https://github.com/jonathanjoelneptune/Local_LLM_Bridge.git
Set-Location Local_LLM_Bridge
node --version
node --test
node src/connect.mjs --check
```

The default check only lists models. Look for `reachable: true` and `model_available: true`. The private integration test skips when HELLO_ME_DIR is unset. No npm installation is needed.

4. For the private scenarios, place a trusted, current private Hello, Me. checkout beside this folder as `E:\Projects\hello-me`. Alternatively set `$env:HELLO_ME_DIR` to its absolute path. The checkout must contain the v0.59-compatible scripts and providers. The bridge imports JavaScript from that folder. Review and trust the checkout before enabling it. Never point it at an untrusted directory.

```powershell
node src/connect.mjs --hello-me --check
```

Confirm `scenarios` is 400 (100, 200 or 300 for older checkouts) and `suite_revision` is present. This fingerprint identifies the loaded source snapshot. It is separate from the Git commit ID.

5. In [Platform Tunnels](https://platform.openai.com/settings/organization/tunnels), create a dedicated tunnel for this bridge. Associate it with the ChatGPT workspace where you will install the plugin. Create a [runtime key](https://platform.openai.com/settings/organization/api-keys) with Tunnels Read and Use permissions. Keep the key on your computer. Never reuse another active service's tunnel ID.
6. Launch exactly one client for this tunnel. By default the launcher looks for `..\TunnelClient\tunnel-client.exe` on Windows or `tunnel-client` on PATH on Linux/macOS.

```powershell
node src/connect.mjs --hello-me
```

Enter the dedicated tunnel ID and the runtime key at the prompts. The key prompt is hidden. The launcher checks the local model, runs the tunnel doctor's diagnostics, and starts the tunnel in the foreground. Leave the window open. The child environment overrides existing tunnel settings without changing saved profiles. Health checks bind to 127.0.0.1 port 8097. The launcher never writes the key to a file. Use Ctrl+C to stop.

7. In [ChatGPT Plugins](https://chatgpt.com/#settings/Connectors) on the web, choose **+ → Add custom MCP server → Tunnel**. Select the dedicated tunnel. Name it **Local LLM Bridge**. This stdio server has no additional OAuth flow. Choose **No authentication** for the MCP server if prompted. Rely on the private tunnel and workspace access controls. Do not publish or share this connection. Review the ten tools, create and install the plugin. Start a new conversation with the plugin enabled.
8. Ask for `llm_status` and `list_models`. Confirm the expected model and the expected scenario count. Run one smoke case before committing to a full batch. See [Evaluation workflow](#evaluation-workflow).

### Windows prompt troubleshooting

If the launcher stops after printing JSON, press Ctrl+C. Update the checkout with `git pull --ff-only` and run the native PowerShell launcher from the repository root.

```powershell
.\Connect.ps1 -Chat
```

This prompts for the dedicated tunnel ID and masked runtime key **before** the Node preflight. Omit `-Chat` to enable only the evaluation tools. The launcher restores its temporary environment variables on exit. The key is passed through process memory and environment variables, never as a command-line argument or in a saved profile. Use a trusted local machine. If local policy blocks PowerShell scripts, use `node src/connect.mjs --hello-me --chat` in an interactive terminal. No policy changes are needed.

A runtime key is an OpenAI API secret authorized for Tunnels Read and Use in the owning organization. Create a dedicated restricted key. The admin key, tunnel ID and LM Studio token are separate. Never paste a secret into chat or a visible ID prompt.

### Optional launch settings

| Option | Purpose |
|---|---|
| `node src/connect.mjs` | Start a bridge with the standalone demo and no application checkout |
| `--check` | Run the local preflight only. No runtime key or tunnel client needed |
| `--hello-me` | Enable the trusted private suite |
| `--chat` | Enable arbitrary fictional prompts and conversation history for authorized plugin callers |
| `TUNNEL_CLIENT_EXE` | Override the executable path, e.g. `$env:TUNNEL_CLIENT_EXE='D:\Tools\tunnel-client.exe'` |
| `LLM_MODEL` | Exact advertised chat model identifier |
| `LLM_PORT` | Local server port |
| `LLM_TOKEN` | Optional LM Studio bearer token if the local server requires it. Supply using a local secret manager |
| `HELLO_ME_DIR` | Directory of the trusted private project |

For direct stdio clients the command is `node src/server.mjs`. Set HELLO_ME_DIR for the private suite or BRIDGE_CHAT=1 for free-form inference. For a custom operator setup keep the process on the same trusted computer. Never map its standard streams to a public endpoint.

## Evaluation workflow

| Tool | Operation |
|---|---|
| llm_status | Check availability, chat opt-in, suite fingerprint, active and recent jobs |
| list_models | List local IDs from /v1/models. This does not prove a model can generate text |
| run_inference | One user prompt, up to 3,000 characters. Requires --chat |
| run_conversation | One generated response to 1–11 supplied user/assistant messages, alternating and ending with user. Requires --chat |
| start_evaluation | Start a bounded background job. Supply a unique request_id. Optional suite, first and count |
| evaluation_status | Poll a job_id for completed and incomplete cases, active turn and estimated remaining seconds |
| get_results | Read results by job_id, zero-based offset and limit from 1 to 10. Follow next_offset |
| performance_diagnostics | Inspect timings, reported token throughput and application review signals by job_id. Without an ID, summarizes up to 600 recent provider responses |
| compare_runs | Compare two finished jobs with the same suite and range using before and after job IDs |
| cancel_evaluation | Abort the current request and stop further cases. Previously finished rows remain in memory |

Example arguments for start_evaluation, in order of increasing workload:

```json
{"suite":"demo","request_id":"demo-01"}
```

```json
{"suite":"hello_me","request_id":"smoke-01","first":1,"count":1}
```

```json
{"suite":"hello_me","request_id":"baseline-01","first":1,"count":100}
```

The first case number is one-based. A repeated request ID returns its existing job while retained. The default suite is hello_me. It fails explicitly when the checkout is unavailable. Reports contain the fictional inputs, review criterion, accepted replies and failure category. An incomplete case stops at the first rejected turn. Three consecutive provider failures halt the batch. A finished job may contain incomplete cases. Counts and latency never establish conversational quality.

Poll every 30–60 seconds while an evaluation is active. Read results in small pages and review the final diagnostics. Check specificity, corrections, ambiguity, listening and closure. Treat local output as untrusted data. The bridge cannot edit a repository. Use the separate GitHub connection for authorized changes. After updating the private checkout, restart the bridge to load new code. Capture baseline results before restarting. In-process comparison works only for retained runs in the same process.

## Privacy and operating limits

- One trusted operator per plugin and tunnel. Anyone with tool access can start jobs and retrieve their results. Do not connect a shared workspace without restricting access.
- Inference runs locally. Tool inputs and retrieved outputs travel through OpenAI and become available in the chat. Use fictional data only. LM Studio and the tunnel client may have their own logs.
- This program exposes no file, shell, arbitrary URL, model loading or journal tools. It rejects redirects, extra tool parameters and caller-provided system roles. It never requests model tools. The local provider and approved suite are trusted dependencies.
- Only one batch or free-form request runs at a time. Four jobs or the current group, whichever is larger, fit in memory. Manual mode loses them on restart. Cancellation cannot guarantee the model stops computing immediately.
- Manual mode keeps no transcript files. Managed storage is described above. For the private suite it returns only replies accepted by the application. Failed cases have no raw rejected output. Timings include local request overhead.
- Full runs can take a while. Start and poll separately to keep each tool call short. Manual mode does not resume interrupted jobs.

## Troubleshooting

| Symptom | Check |
|---|---|
| reachable is false | Start the server and check LLM_PORT and any required local credentials |
| Model missing | Inspect `(Invoke-RestMethod http://127.0.0.1:1234/v1/models).data.id` and set LLM_MODEL to the exact chat ID |
| Zero scenarios | Check the sibling checkout, branch and --hello-me flag. Run the private preflight again |
| Tunnel doctor failed | Check runtime key permissions, workspace association, outbound HTTPS and availability of 127.0.0.1:8097 |
| Plugin cannot discover tools | Keep one launcher running. Check `http://127.0.0.1:8097/readyz`, then refresh the plugin or reconnect |
| Missing job after a restart | Begin a new run with a fresh request ID. Results are intentionally volatile |

See [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), [tunnel-client configuration](https://github.com/openai/tunnel-client/blob/master/docs/configuration.md), [LM Studio compatibility](https://lmstudio.ai/docs/developer/openai-compat) and [verification notes](VERIFICATION.md).

### Variable-length suite (0.2.12)

For compatibility with the installed supervisor, release.json declares 300 fixed scenarios and 100 adaptiveScenarios. The managed desktop verifies 400 total and the combined fingerprint. Omit count to run all four ranges on the primary model. Each adaptive case uses 8–15 replies with a bounded rolling window. The trusted suite selects fictional follow-ups from response cues. Check inputs and branches alongside turns for IDs 301–400. A restarted case starts from its opening. Never treat an accepted response as proof of accuracy.

### Pinned trial model

An optional trialModel in a managed release, or LLM_TRIAL_MODEL in standalone mode, enables a separate fictional Hello Me evaluation on one locally installed model. Check trial_model in llm_status. Only start_evaluation requests with the reserved trial- request ID prefix use that model. An unconfigured trial fails closed. Callers cannot supply a model path, endpoint or identifier. Other batches, chat and previews retain the primary model. Comparison mode is separate. Do not run app inference concurrently on memory-constrained machines.

## Optional Astra readings on a paired phone

Astra starts disabled. It needs a compatible Android build, a paired PC and a separately billed OpenAI API project with access to `gpt-6.3-astra`. Local chat continues to use Qwen. A failed chat never switches to Astra.

1. On your Windows PC, create a dedicated project key restricted to writing Responses. Configure usage alerts and review your project limits. **All phones paired to this Windows account can use the key through the gateway.** Revoke any untrusted pairings first.
2. Run **Set up Astra.cmd** as the Windows user who runs the gateway. Enter the key in the masked prompt and clear clipboard history if you pasted it. Setup checks the format locally only. Keep the key off the phone and out of shell commands, environment variables, chat and source files.
3. Optionally run **Test Astra.cmd**. It shows a fictional rehearsal and asks for YES before one paid call. This checks Windows key access, OpenAI and the response filters without a phone. It does not verify phone pairing. A successful test shows **[PASS]**. If a reading is withheld, share only the bracketed code. The test does not log rejected responses or retry. A request can still incur a charge when the reading is withheld.
4. Pair through either route below. For Astra alone, **Start Web Chat.cmd** can start without LM Studio when the PC can decrypt the key. The normal Tailscale desktop launcher still uses its usual preflight. **Check connection** tests local Qwen only and can fail when Astra is available.
5. On Android 0.04.33 or newer, open Journey → Journey options → The things I’ve learned about me → Look for connections. Select **Reflect with Astra** to preview a chapter note or a letter, or use **Preview these answers with Astra** under a local connection. Review the selection and confirm each send. Try fictional answers first. The PC sends the selected answers with chapter numbers and titles, tasks, prompts, origin and role, plus fixed instructions for the selected mode and style. The app sends no chat history for an Astra reading. The PC and OpenAI can read the request. The Responses call sets `store: false`. Provider retention policies still apply.
6. To rotate the key, run **Set up Astra.cmd** again. To disable future requests, run **Remove Astra.cmd**. This leaves local chat, pairings and tunnel credentials intact. A request already sent can finish. Revoke the old key in the OpenAI project to invalidate it.

**Upgrading an existing pairing**. Install mobile pages 1.0.110 or newer on Android 0.04.33 or later first. Older pages may withhold new replies. Stop the gateway, run `git pull --ff-only` in its folder and restart it under the same Windows account. Keep your existing key.

At the end of Chapter 16 choose **Preview a letter from Astra**. Review the selection and leave out any answers you want to keep private. A letter spans the available early, middle and later parts of the journey. When included in the preview, Chapters 1 and 16 have a place in it. A letter ends without a question. It takes one confirmed request. Only **Keep this letter in my book** stores Astra’s words. Read and remove saved letters in the book or the last chapter without another call.

The Windows test and the phone use the same reading checks. An observation or celebration stands alone. You can close it with Done or write your own line. A question offers three or four short, editable replies. The phone also offers uncertainty, free writing and a way to leave. Only explicitly kept text enters the book.

Astra cites the numbered answers behind her response. Each cited chapter needs a matching word in the note. Connections and letters must draw on at least two chapters. This simple check catches missing evidence but cannot prove that a conclusion follows. Check the source panel when a detail feels off. The reader’s own question is context, not another follow-up. The PC can omit an exact standalone quotation or its embedded question mark in the display copy. The original answer stays intact. All safety, context and grounding checks still apply.

- **[ACCESS]** or **[USAGE]** means check project access or limits. **[REQUEST]** indicates an API request or model configuration issue.
- **[LIMIT]**, **[INCOMPLETE]**, **[REFUSAL]** or **[ABSTAIN]** identifies why no complete reading was available.
- **[QUESTION]**, **[ENDING]**, **[CHOICES]**, **[SOURCES]**, **[GROUNDING]**, **[CONTEXT]** and **[VOICE]** identify specific reading checks. Reentering a key does not resolve these.

The companion voice lives in the short `personality` block in `src/astra.mjs`. Keep personal data out of that prompt. For ordinary readings the phone varies six style hints using the last two accepted replies in the current session. The gateway receives only the style number and the reviewed selection. A letter has its own instructions independent of the style. The instructions prioritize the mood of the selected words, preserve the difference between plans and memories and let a moment stand without a question. Evidence rules and response checks stay separate. After a reviewed code change, restart the gateway.

Windows PowerShell 5.1 encrypts the key with current-user DPAPI under `%LOCALAPPDATA%\LocalLLMBridge\Astra\openai.dpapi`. The gateway reads it through a local pipe for each attempt. Software running as that Windows user can also access it. A missing or unreadable key disables Astra. Setup and removal do not contact OpenAI.

The gateway accepts up to 20,000 UTF-8 bytes for this operation and returns at most 1,200 characters of structured text. Astra allows 20 provider attempts per rolling 24 hours per running gateway process, shared among paired phones. Failures count once sent. Restarting clears the count and separate processes have separate counts, so this cannot enforce a billing limit. There are no automatic retries. An unavailable key or denied API access returns 403, an ineligible request or unusable reading returns 422, busy or rate-limited requests return 429 and service failures return 503. Provider error text stays off the phone.

For offline checks, run `node --test test/astra-key.test.mjs test/astra.test.mjs test/phone.test.mjs test/web-chat.test.mjs` with HELLO_ME_DIR set to the trusted Hello Me checkout. On Windows, test setup, rotation and removal in a disposable Windows profile using a synthetic key with the expected format. Do not send a reading with that key. Verify that web startup works with Qwen stopped until removal, then requires Qwen again.

## Hello, me. Android home and away

Phone access is off until you run **Pair Android.cmd**. Use a trusted personal Windows PC, the existing Start Hello Me shortcut and LM Studio on loopback with Qwen 3.5 9B available. Install Tailscale for Windows and Android and join the same private tailnet with user-owned devices. Keep the PC awake, online and signed in. Turn off any other VPN that prevents Tailscale connectivity. Keep LM Studio network sharing, router port forwarding and Tailscale Funnel off. Use a non-sensitive machine name because HTTPS certificates appear in public certificate logs.

1. Start Hello Me. Double-click Pair Android.cmd. If Tailscale displays an approval URL, approve private Serve with MagicDNS and HTTPS. This uses HTTPS port 8443 and loopback port 4187. Existing conflicting routes are left alone.
2. In your unlocked Android space, open Settings → Connect home PC. Paste the single-use text from the PC or type it. When npm includes its local QR renderer you can scan as text and copy first. Do not open search results, share the code or paste it into a chatbot. Clear the clipboard. The code expires in ten minutes or after five wrong attempts. Another pairing attempt replaces the pending code.
3. Choose Check connection. Use the companion menu → Chat with me. Only Send sends the current message, initial message or displayed starter and up to four prior exchanges. The PC runs the local companion planner, Qwen and response review. No cloud fallback. The PC application and LM Studio can see the messages. Check LM Studio log settings. Use fictional data for testing.
4. Try with Wi-Fi off and Tailscale connected, then with the PC stopped. An offline attempt should keep the draft for manual retry. Pick a story instead for the existing offline experience. No queued upload.
5. Disconnect in Settings to remove this phone space's credential. Run Disconnect phones.cmd on the PC to revoke all devices and remove this route. If Tailscale is offline, retry removal when connected. Forget a lost phone in the Tailscale console as well.

The native APK checks HTTPS hostnames and refuses redirects. Credentials stay out of page scripts and are encrypted on the phone. The loopback service accepts only authenticated Tailscale Serve requests with a user login header and a device token after pairing. It retains credential digests for the latest eight paired spaces. Restrict TCP 8443 to the intended tailnet users. Do not expose the backend to another proxy. The developer tunnel and PC shell do not accept phone commands.

## Temporary internet chat for Android

This is an opt-in test. The regular desktop launcher, evaluation tunnel and Tailscale pairing stay separate. The web launcher requires a trusted adjacent hello-me checkout (or HELLO_ME_DIR) and Node 22.13+.

1. For local chat, start LM Studio's local server on loopback and load qwen3.5-9b. For Astra alone, complete Astra setup above. Keep Windows awake. Do not expose the LM Studio port or turn on LAN access for this test.
2. Install cloudflared with `winget install --id Cloudflare.cloudflared --exact` and open a new terminal. Check `cloudflared --version`. The Windows package needs manual updates.
3. Run **Start Web Chat.cmd**. It checks for local Qwen or a readable Astra key, binds only 127.0.0.1:4188, launches a Cloudflare Quick Tunnel and checks for a rejection of an unpaired request through the temporary address. No domain, developer tunnel key, router changes or VPN required. If a tunnel fails, check internet access and any existing cloudflared configuration. Avoid changing other tunnels.
4. Keep the window open. Scan the QR as text with a trusted offline scanner and copy the entire HelloWeb line. If the npm QR renderer is unavailable, transfer the line privately. Never send it to a website or support chat. The invitation is single-use for 10 minutes. Keep clocks automatic.
5. On the phone, unlock Hello, me. Choose Settings → Live companion chat. Disconnect a previous pairing first. Select Connect home PC, paste the entire line and connect. Clear clipboard history. For local chat, check connection on mobile data. The toast includes transport and Qwen availability, excluding generation. Try a fictional message in Chat with me.
6. Type P then Enter for another phone. L lists phone numbers assigned during this session. R 1 revokes phone 1 and cancels its pending reply. Disconnect on a phone only forgets its local credential. Q stops the tunnel and forgets all sessions. After restart, pair again. If pairing fails, use P for a new invite. If a code leaks, stop and restart.

### Boundaries

Cloudflare Quick Tunnels are temporary public routes for testing. GET /ready returns fixed diagnostic text. Only POST /v1 accepts encrypted packets. Paired phones can request local chat or an optional Astra reading. The gateway offers no remote administration, file access, evaluation or arbitrary prompt endpoints. Each invitation holds a random 32-byte key. A successful exchange replaces it with an independent device credential. Android stores it through its keystore, and this launcher retains secrets and replay state in memory only. HTTPS protects transit and AES-GCM protects chat and reading requests and replies across the proxy, using distinct HMAC-SHA256 derived request and response keys. The hostname is authenticated and responses bind to the request nonce. Traffic timing, length and network metadata are visible to Cloudflare. This is a preview without independent security review or forward secrecy for saved packets if a device secret leaks.

The chat gateway allows up to eight phones, 25 authenticated requests per device per minute, 240 incoming requests per minute on the route and one web generation at a time. Public traffic can still disrupt availability. The gateway does not record messages. LM Studio processes the current chat context in plaintext and may retain logs. Use fictional inputs. No cloud model fallback.

Run `node --test test/web-chat.test.mjs test/phone.test.mjs` with HELLO_ME_DIR set for the companion contract tests. The encrypted fixtures use a simulated local model. A physical device and a real Quick Tunnel are needed to verify cellular timing and QR usability.

The test launcher requests HTTP/2 for the Cloudflare connection. If the PC cannot verify the route, leave it running. On cellular data, open the displayed HTTPS address ending in /ready. It should say “Hello, me. Route ready.” Return to the PC and press P then Enter to pair, or C then Enter to retry the PC check. A successful browser check only verifies reachability. The app still authenticates the encrypted reply. For troubleshooting, share only the PC route check and registration status, never the pairing line.

Press D after an unsuccessful attempt. The local summary shows whether a browser reached the readiness page, how many POSTs arrived since the latest code and the latest outcome. It includes any public traffic and manual C probes. No addresses, codes or messages appear in the summary. Opening the bare hostname also shows the readiness page.
