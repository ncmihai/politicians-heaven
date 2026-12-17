# BC250 Deployment — Politicians Heaven Co-op Server (`heaven.ncmihai.dev`)

This server runs as a user-level `systemd` service for user `ncm` (no `sudo` required; `Linger=yes`) on `127.0.0.1:3011`, exposed via a dedicated user-level `cloudflared-heaven.service` tunnel (matching `arena-web.service` / `cloudflared-arena.service` and `amdedat`).

> **Why port `3011`?** On `BC250`, port `3010` is occupied by `studio.service` (`~/studio/studio.py`) and `3020` by `arena-web.service` (`dragon-arena`). Local dev (`npm run dev:server`) still defaults to `3010`, and production clients connect to `wss://heaven.ncmihai.dev`.

## 1. First-Time Setup on BC250

```bash
cd ~/projects
git clone https://github.com/ncmihai/politicians-heaven.git
cd politicians-heaven
npm ci
npm run build:server
```

Verify the Node 22 binary path (`which node` should be `/usr/bin/node`; if using `nvm`, update `ExecStart=` in the unit below):

```bash
mkdir -p ~/.config/systemd/user
cp server/deploy/politicians-heaven.service ~/.config/systemd/user/politicians-heaven.service
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user daemon-reload
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user enable --now politicians-heaven.service
```

Verify health locally:

```bash
curl -fsS http://127.0.0.1:3011/health
# Expected: {"ok":true,"rooms":0,"players":0,"uptimeSec":...}
```

## 2. Expose `heaven.ncmihai.dev` via Dedicated Cloudflare Tunnel

Create the tunnel (record the printed UUID as `TUNNEL_ID`) and lock down its credentials file:

```bash
cloudflared tunnel create heaven
# Example: TUNNEL_ID="<uuid-from-output>"
chmod 400 "$HOME/.cloudflared/${TUNNEL_ID}.json"
```

Write `~/.cloudflared/heaven-config.yml` (metrics port `20248` is the next free slot after `20245` studio / `20246` arena / `20247` amdedat; adjust if already taken):

```yaml
tunnel: <TUNNEL_ID>
credentials-file: /home/ncm/.cloudflared/<TUNNEL_ID>.json
metrics: 127.0.0.1:20248
ingress:
  - hostname: heaven.ncmihai.dev
    service: http://127.0.0.1:3011
  - service: http_status:404
```

Route DNS **with `--config` explicitly passed** (otherwise `cloudflared` reads `~/.cloudflared/config.yml` by default and attaches the CNAME to the `cumvoteaza` tunnel instead):

```bash
cloudflared --config "$HOME/.cloudflared/heaven-config.yml" tunnel route dns "<TUNNEL_ID>" heaven.ncmihai.dev
```

Install and start `cloudflared-heaven.service` (replacing `<TUNNEL_ID>`):

```bash
sed "s/<TUNNEL_ID>/${TUNNEL_ID}/g" server/deploy/cloudflared-heaven.service \
  > ~/.config/systemd/user/cloudflared-heaven.service
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user daemon-reload
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user enable --now cloudflared-heaven.service
cloudflared --config "$HOME/.cloudflared/heaven-config.yml" tunnel info "<TUNNEL_ID>"
```

Register port `3011` in `~/projects/PORTS.md`:

```markdown
| 3011 | politicians-heaven | heaven.ncmihai.dev | ~/projects/politicians-heaven (tunnel <TUNNEL_ID>) |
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
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user restart politicians-heaven.service
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user status politicians-heaven.service --no-pager
```

## 4. Environment Variables (Optional)

- `HOST` (default `127.0.0.1`)
- `PORT` (default `3010` in code; set to `3011` in `politicians-heaven.service` on BC250)
- `ALLOWED_ORIGINS` (comma-separated WebSocket `Origin` allowlist; defaults to `https://cumvoteaza.ncmihai.dev`, `https://heaven.ncmihai.dev`, and local dev ports `5174`, `4173`, `3000`).
