# Start here

This zip holds the whole hops genommen repo on branch `dashboard`
(= PR #2 plus the clickable prototype and the agent/backend handover doc).

## 1. Look at the prototype (no install)
Double-click `prototype/index.html`. It opens in any browser, works offline.

## 2. Run the backend locally (Mac)
Needs Node 22.23+ (`brew install node`).

    cd platform
    npm install
    npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317 --local
    npm run dev      # http://localhost:5173
    npm test

Without SMS/email API keys everything runs as a dry run (messages land in the outbox).
Deploy and secrets: see `platform/README.md` (needs the team's Cloudflare login).

## 3. Push the branch to GitHub
The git history is included. From this folder, with an account that has write access:

    git push -u origin dashboard

## What's where
- `prototype/index.html`: clickable prototype (buyer, farmer, team views)
- `docs/HANDOVER-agent-backend.md`: changes for the agent and backend team
- `platform/`: Cloudflare Worker + D1 backend
- `agent/TELNYX.md`: phone agent setup
- `docs/FLOW.md`, `docs/PRODUCT.md`: flow and product decisions
