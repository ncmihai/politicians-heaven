# BC250 Deployment — Politicians Heaven Co-op Server (`heaven.ncmihai.dev`)

This server runs as a user-level `systemd` service for user `ncm` (matching `cumsevoteaza-web.service`) on `127.0.0.1:3010`.

## 1. First-Time Setup on BC250

```bash
cd ~/projects
git clone git@github.com:ncmihai/politicians-heaven.git
cd politicians-heaven
npm ci
npm run build:server
```

Verify the Node 22 binary path:

```bash
which node
```

If `which node` is not `/usr/bin/node` (for example under `~/.nvm/...`), update `ExecStart=` in `~/.config/systemd/user/politicians-heaven.service` to match.

Install and enable the user unit:

```bash
mkdir -p ~/.config/systemd/user
cp server/deploy/politicians-heaven.service ~/.config/systemd/user/politicians-heaven.service
# Edit ExecStart if `which node` != /usr/bin/node
XDG_RUNTIME_DIR=/run/user/1000 systemctl --user daemon-reload
XDG_RUNTIME_DIR=/run/user/1000 systemctl --user enable --now politicians-heaven.service
sudo loginctl enable-linger ncm
```

Verify health locally:

```bash
curl -fsS http://127.0.0.1:3010/health
# Expected: {"ok":true,"rooms":0,"players":0,"uptimeSec":...}
```

Record port `3010` (`politicians-heaven` WebSocket Co-op server, `heaven.ncmihai.dev`) in your BC250 `PORTS.md`.

## 2. Expose `heaven.ncmihai.dev` via Cloudflare Tunnel

Use whichever management mode your BC250 `cloudflared` daemon uses:

### Option A — Remotely managed (Cloudflare Zero Trust Dashboard)

1. Open **Zero Trust → Networks → Tunnels → `<BC250 tunnel>` → Public Hostname → Add a public hostname**.
2. Set:
   - **Subdomain:** `heaven`
   - **Domain:** `ncmihai.dev`
   - **Type:** `HTTP`
   - **URL:** `127.0.0.1:3010`
3. Save (Cloudflare automatically creates the CNAME and proxies WebSockets over `wss://heaven.ncmihai.dev`).

### Option B — Locally managed (`/etc/cloudflared/config.yml`)

Add the ingress rule **above** the final catch-all `service: http_status:404`:

```yaml
ingress:
  - hostname: heaven.ncmihai.dev
    service: http://127.0.0.1:3010
  # ... existing rules ...
  - service: http_status:404
```

Then add DNS and restart `cloudflared`:

```bash
cloudflared tunnel route dns <TUNNEL_NAME> heaven.ncmihai.dev
sudo systemctl restart cloudflared
```

Confirm externally:

```bash
curl -fsS https://heaven.ncmihai.dev/health
```

## 3. Updating After a New Release

```bash
cd ~/projects/politicians-heaven
git pull --ff-only
npm ci
npm run build:server
XDG_RUNTIME_DIR=/run/user/1000 systemctl --user restart politicians-heaven.service
XDG_RUNTIME_DIR=/run/user/1000 systemctl --user status politicians-heaven.service --no-pager
```

## 4. Environment Variables (Optional)

- `HOST` (default `127.0.0.1`)
- `PORT` (default `3010`)
- `ALLOWED_ORIGINS` (comma-separated WebSocket `Origin` allowlist; defaults to `https://cumvoteaza.ncmihai.dev`, `https://heaven.ncmihai.dev`, and local dev ports `5174`, `4173`, `3000`).
