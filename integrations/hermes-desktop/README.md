# Hermes Desktop

Experimental macOS integration. Verified against Hermes 0.23.3, where the
Desktop app is a client of one launchd-supervised gateway per Hermes home.
Internal gateway APIs can change between Hermes releases.

No Hermes plugin or setup step is needed. Add a `hermesDesktop` provider
instance with the Hermes root (usually `~/.hermes`) as `home`; fresh discovery
includes it automatically. Every profile the gateway serves appears in Pokite.

Pokite connects the way Hermes's own CLI, TUI and Desktop do. It asks the
owner-only control socket (`<home>/gateway.sock`) to identify the gateway and to
mint single-use, 30-second tickets, then calls the gateway's loopback API with
them: REST for transcripts (`x-hermes-gateway-ticket`), and the
`hermes-gateway-v1` WebSocket for `session.active_list`, `session.resume`,
`session.create` and `prompt.submit`. Tickets are never logged or sent to the
browser. Navigation metadata is read from each profile's `state.db`.

Sending attaches with `session.resume` (`omit_messages`) and admits the prompt
into Hermes's own per-session FIFO, so a busy session queues natively. The
`input_id` is derived from Pokite's queue request ID: a retried item is the
same admission, never a second prompt. An answered refusal is reported as not
sent; a lost answer stays uncertain and is not replayed. Pokite closes its
socket without `session.detach`, which Hermes treats as an unwatched session,
never as an end; the turn keeps running. New sessions use Desktop's `gui`
surface, so they list in Desktop as well.

Native approvals and model selection remain in Desktop. A session waiting for
approval shows as waiting in Pokite.

Earlier Pokite releases installed a `plugins/pokite` dashboard plugin. Hermes
0.23 no longer exposes what it relied on; remove it with
`hermes plugins disable pokite` (add `--profile <name>` for a named profile).
