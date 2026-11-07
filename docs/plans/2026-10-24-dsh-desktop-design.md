# DeepSeek Harness Desktop

Connect to the existing Desktop Host, retaining its session writer and profile.
The Desktop profile loads `server/dsh-desktop-bridge.mjs` with Cordis's supported
plugin mechanism. The bridge publishes a loopback launch URL, PID and unique
generation to a mode-0600 file and removes its own record on disposal. It does
not start another Host or change the application bundle.

Configure the existing `dsh` instance with an absolute `desktopStateFile` path.
Pokite validates ownership, permissions, loopback origin and live PID before
using the record. It exchanges the Host launch URL for the existing browser
session credential, keeping the same approval/event behavior as the desktop
owner. This intentionally does not use the independent `/connect` API operator,
whose interaction permissions differ. Credentials remain local to Pokite.

A generation change invalidates transports and cached projections before
reconnecting. Accepted prompt IDs remain cached to avoid replay. Missing or
invalid records fail closed without falling back to a separate web process.
Instances without `desktopStateFile` retain web-mode behavior.

Desktop profile patch example (replace both absolute paths):

```yaml
- insert:
    - id: pokite-desktop-bridge
      name: "file:///absolute/pokite/server/dsh-desktop-bridge.mjs"
      config:
        file: "/absolute/private-state/dsh-desktop.json"
```

The profile supports configuration hot reload. Removing this inserted entry
disables the bridge; removing `desktopStateFile` restores web URL configuration.
Validate discovery, private permissions, disposal, port changes and credential
exchange with isolated servers; verify real Desktop history read-only. Existing
protocol fixtures cover send, streaming, prompt deduplication and approvals.
