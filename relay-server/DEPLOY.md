# Running the relay on Proxmox (shared tables + TV view)

The relay lets your phone share a table that friends and TVs can follow from anywhere.
It's one file (`server.mjs`) with no dependencies, and needs Node.js 18+.

## 1. Container

Create a small Debian 12 LXC (1 core, 512 MB RAM and 2 GB disk is plenty). So Tailscale can run inside it,
add these lines to `/etc/pve/lxc/<CTID>.conf` on the Proxmox host, then restart the container:

```
lxc.cgroup2.devices.allow: c 10:200 rwm
lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
```

## 2. Install the relay

Inside the container:

```bash
apt update && apt install -y nodejs curl git
git clone https://github.com/mmoheng/MTG-Table.git /opt/mtg-table
mkdir -p /var/lib/mtg-relay
```

Create `/etc/systemd/system/mtg-relay.service`:

```ini
[Unit]
Description=MTG Table relay
After=network.target

[Service]
WorkingDirectory=/opt/mtg-table/relay-server
ExecStart=/usr/bin/node server.mjs
Environment=PORT=8787
Environment=DATA_DIR=/var/lib/mtg-relay
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload && systemctl enable --now mtg-relay
curl http://localhost:8787/health   # {"ok":true,...}
```

## 3. Put it online with Tailscale Funnel

```bash
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up --hostname mtg
tailscale funnel --bg 8787
```

The first time, `tailscale funnel` may print a link to enable HTTPS and Funnel for your tailnet. Approve it, then
run the command again. It prints your public address, for example `https://mtg.<your-tailnet>.ts.net`.

## 4. Tell the app about it

In the GitHub repo, go to **Settings → Secrets and variables → Actions → Variables** and add
`RELAY_URL` = your Funnel address. The next deploy builds it in as the default, so friends don't type anything.
You can also set it per phone under Settings → Share this table online → Server address.

## Settings (environment variables)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8787 | Port to listen on |
| `DATA_DIR` | `./data/tables` | Where tables are saved |
| `TABLE_TTL_DAYS` | 14 | Delete tables with no updates for this long |
| `MAX_TABLES` | 500 | Total tables allowed |
| `MAX_VIEWERS_PER_TABLE` | 50 | Live viewers per table |
| `CORS_ALLOW_ORIGIN` | `*` | Set to your app origin (e.g. `https://mmoheng.github.io`) to lock it down |

## Security

- Only the phone that created a table holds its secret key, so only that phone can change it. Anyone with the
  5-character code can watch.
- After about 30 wrong codes in 10 minutes, an address is blocked for a while. New tables are limited to 20 per hour per address.
- Funnel only exposes this one port. Nothing else on your network is reachable.

## Updating

```bash
cd /opt/mtg-table && git pull && systemctl restart mtg-relay
```
