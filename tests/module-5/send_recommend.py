#!/usr/bin/env python3
"""Recommendation form simulator (stands in for the store's "help me choose" form).

Sends one request to Module 5's webhook with the secret header X-Recommend-Secret
(RECOMMEND_WEBHOOK_SECRET, read from .env and never printed). Standard library only.

Examples (run from the project root):
  python tests/module-5/send_recommend.py "Road running shoes under 3000"
  python tests/module-5/send_recommend.py "Running shoes" --email vikram.singh@example.com
  python tests/module-5/send_recommend.py "Yoga gear" --category Fitness --budget 1000
  python tests/module-5/send_recommend.py "x" --request-id test-dup-1        (send twice = duplicate)
  python tests/module-5/send_recommend.py "x" --bad-secret                   (n8n should refuse: 403)
  python tests/module-5/send_recommend.py "x" --test-url                     (editor "Listen for test event")
Request ids default to test-req-<random>, so test rows are easy to find.
"""
import argparse, json, os, sys, urllib.error, urllib.request, uuid

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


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
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows console: ₹ and Hindi
    p = argparse.ArgumentParser(description="Send a product-recommendation request to Module 5.")
    p.add_argument("message", help="What the customer wants, in their words")
    p.add_argument("--email", default="", help="customer_email (default: none = guest)")
    p.add_argument("--request-id", help="request_id (default: random test-req-...). Reuse one to test duplicates.")
    p.add_argument("--session", default="test-session-5", help="session_id (default: test-session-5)")
    p.add_argument("--category", help="form field category (optional)")
    p.add_argument("--budget", help="form field budget_max (optional)")
    p.add_argument("--body", help="Send this raw JSON body instead (for invalid-input tests)")
    p.add_argument("--no-secret", action="store_true", help="Leave out the secret header (should be refused)")
    p.add_argument("--bad-secret", action="store_true", help="Send a wrong secret (should be refused)")
    p.add_argument("--test-url", action="store_true", help="Use /webhook-test/ (editor 'Listen for test event')")
    p.add_argument("--base", default="http://localhost:5679", help="n8n base URL")
    a = p.parse_args()

    env = read_env(os.path.join(ROOT, ".env"))
    secret = env.get("RECOMMEND_WEBHOOK_SECRET", "")
    if not secret and not a.no_secret:
        sys.exit("RECOMMEND_WEBHOOK_SECRET is missing from .env")

    if a.body:
        body = a.body.encode()
    else:
        payload = {
            "request_id": a.request_id or f"test-req-{uuid.uuid4().hex[:10]}",
            "session_id": a.session,
            "message": a.message,
        }
        if a.email:
            payload["customer_email"] = a.email
        if a.category:
            payload["category"] = a.category
        if a.budget:
            payload["budget_max"] = a.budget
        body = json.dumps(payload, ensure_ascii=False).encode()
    headers = {"Content-Type": "application/json"}
    if not a.no_secret:
        headers["X-Recommend-Secret"] = "wrong-secret" if a.bad_secret else secret

    url = f"{a.base}/{'webhook-test' if a.test_url else 'webhook'}/product-recommendations"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    print("POST", url)
    print("body:", body.decode())
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            status, text = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read().decode()
    except urllib.error.URLError as e:
        sys.exit(f"Could not reach n8n: {e.reason}")
    print("status:", status)
    try:
        print("response:", json.dumps(json.loads(text), ensure_ascii=False, indent=2))
    except ValueError:
        print("response:", text)


if __name__ == "__main__":
    main()
