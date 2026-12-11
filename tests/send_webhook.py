#!/usr/bin/env python3
"""Shopify webhook simulator (mock mode).

Sends a sample payload to an n8n webhook exactly the way Shopify does: same headers, and an
X-Shopify-Hmac-Sha256 signature computed from the raw body with SHOPIFY_WEBHOOK_SECRET (read from .env).
Standard library only, so no installs are needed.

Examples (run from the project root):
  python tests/send_webhook.py orders/create tests/sample-payloads/shopify-orders-create.json
  python tests/send_webhook.py orders/create tests/sample-payloads/shopify-orders-create.json --webhook-id dup-test-1
  python tests/send_webhook.py orders/create tests/sample-payloads/shopify-orders-create.json --bad-signature
  python tests/send_webhook.py orders/create tests/sample-payloads/shopify-orders-create.json --test-url

Topics map to n8n paths (/ and _ become -): orders/create -> /webhook/shopify/orders-create,
  inventory_levels/update -> /webhook/shopify/inventory-levels-update
"""
import argparse, base64, hashlib, hmac, json, os, sys, urllib.error, urllib.request, uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read_env(path):
    env = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    env[k.strip()] = v.strip()
    return env


def main():
    p = argparse.ArgumentParser(description="Send a signed, Shopify-style webhook to n8n.")
    p.add_argument("topic", help="Shopify topic, e.g. orders/create")
    p.add_argument("payload", help="Path to a JSON payload file")
    p.add_argument("--webhook-id", help="X-Shopify-Webhook-Id (default: random). Reuse one to test duplicates.")
    p.add_argument("--bad-signature", action="store_true", help="Send a wrong signature (should be rejected)")
    p.add_argument("--test-url", action="store_true",
                   help="Use /webhook-test/ (n8n editor 'Listen for test event') instead of the published /webhook/")
    p.add_argument("--base-url", help="n8n base URL (default: http://localhost:<N8N_HOST_PORT>)")
    args = p.parse_args()

    env = read_env(os.path.join(ROOT, ".env"))
    if (os.environ.get("APP_MODE") or env.get("APP_MODE")) == "live":
        sys.exit("APP_MODE is live: mock senders are off so fake data is never saved as real. Set APP_MODE=mock first.")
    secret = os.environ.get("SHOPIFY_WEBHOOK_SECRET") or env.get("SHOPIFY_WEBHOOK_SECRET")
    if not secret:
        sys.exit("SHOPIFY_WEBHOOK_SECRET is not set in .env")

    with open(args.payload, "rb") as f:
        raw = f.read()                                   # sign the exact bytes we send
    json.loads(raw)                                      # fail early on a broken file

    key = b"wrong-secret" if args.bad_signature else secret.encode()
    signature = base64.b64encode(hmac.new(key, raw, hashlib.sha256).digest()).decode()
    webhook_id = args.webhook_id or str(uuid.uuid4())

    base = args.base_url or f"http://localhost:{env.get('N8N_HOST_PORT', '5679')}"
    prefix = "webhook-test" if args.test_url else "webhook"
    url = f"{base}/{prefix}/shopify/{args.topic.replace('/', '-').replace('_', '-')}"

    req = urllib.request.Request(url, data=raw, method="POST", headers={
        "Content-Type": "application/json",
        "X-Shopify-Topic": args.topic,
        "X-Shopify-Webhook-Id": webhook_id,
        "X-Shopify-Hmac-Sha256": signature,
        "X-Shopify-Shop-Domain": "mock-store.myshopify.com",
        "X-Shopify-API-Version": "2026-10",
        "User-Agent": "Shopify-Webhook-Simulator (mock mode)",
    })
    print(f"POST {url}\n  topic={args.topic}  webhook_id={webhook_id}  signature={'WRONG' if args.bad_signature else 'valid'}")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            status, body = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        status, body = e.code, e.read().decode()
    except urllib.error.URLError as e:
        sys.exit(f"Could not reach n8n at {url}: {e.reason}")
    print(f"  -> HTTP {status}  {body}")


if __name__ == "__main__":
    main()
