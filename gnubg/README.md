# GNU Backgammon analysis container

An optional, separate Cloudflare Containers Worker that runs stock `gnubg -t` (installed from Debian at image build time — no GPL code is copied into this repository). It scales to zero after 2 minutes of inactivity and caps at 2 instances.

DoubleCube works without this Worker: `/board?mode=analyze` uses its own 270 KB on-device engine by default, and only shows the **GNU Backgammon (2-ply)** button when `GNUBG_URL` and `GNUBG_KEY` are configured on the site Worker.

## Deploying (requires Workers Paid plan + Docker)

```bash
cd gnubg
npm install
npx wrangler deploy
```

Then generate a shared secret and configure both Workers:

```bash
KEY=$(openssl rand -hex 32)
printf %s "$KEY" | npx wrangler secret put GNUBG_KEY
```

In `site/`, set the same secret (`GNUBG_KEY`) and the deployed container Worker's URL (`GNUBG_URL`, e.g. `https://doublecube-gnubg.<your-subdomain>.workers.dev`) on `doublecube-staging` and `doublecube`.
