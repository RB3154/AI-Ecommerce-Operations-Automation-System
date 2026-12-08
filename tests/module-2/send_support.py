#!/usr/bin/env python3
"""Support chat simulator (stands in for the website chat form).

Sends one customer message to Module 2b's webhook with the shared secret header X-Support-Secret
(SUPPORT_WEBHOOK_SECRET, read from .env and never printed). Standard library only.

Examples (run from the project root):
  python tests/module-2/send_support.py "Where is my order #1005?" --email kavya.reddy@example.com
  python tests/module-2/send_support.py "I want to talk to a person" --message-id dup-1      (send twice = duplicate)
  python tests/module-2/send_support.py "hi" --no-secret                                    (n8n should refuse)
  python tests/module-2/send_support.py "hi" --test-url                                     (editor "Listen for test event")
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
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows console: Hindi or special dashes in replies
    p = argparse.ArgumentParser(description="Send a support message to Module 2b.")
    p.add_argument("message", help="The customer's message")
    p.add_argument("--email", default="kavya.reddy@example.com", help="customer_email (default: a mock customer)")
    p.add_argument("--message-id", help="message_id (default: random). Reuse one to test duplicates.")
    p.add_argument("--session", default="test-session-1", help="session_id (default: test-session-1)")
    p.add_argument("--body", help="Send this raw JSON body instead (for invalid-input tests)")
    p.add_argument("--no-secret", action="store_true", help="Leave out the secret header (should be refused)")
    p.add_argument("--bad-secret", action="store_true", help="Send a wrong secret (should be refused)")
    p.add_argument("--test-url", action="store_true", help="Use /webhook-test/ (editor 'Listen for test event')")
    p.add_argument("--base", default="http://localhost:5679", help="n8n base URL")
    a = p.parse_args()

    env = read_env(os.path.join(ROOT, ".env"))
    secret = env.get("SUPPORT_WEBHOOK_SECRET", "")
    if not secret and not a.no_secret:
        sys.exit("SUPPORT_WEBHOOK_SECRET is missing from .env")

    body = a.body.encode() if a.body else json.dumps({
        "message_id": a.message_id or f"msg-{uuid.uuid4().hex[:12]}",
        "session_id": a.session,
        "customer_email": a.email,
        "message": a.message,
        "channel": "webhook",
    }).encode()
    headers = {"Content-Type": "application/json"}
    if not a.no_secret:
        headers["X-Support-Secret"] = "wrong-secret" if a.bad_secret else secret

    url = f"{a.base}/{'webhook-test' if a.test_url else 'webhook'}/support/message"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    print("POST", url)
    print("body:", body.decode())
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            status, text = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read().decode()
    except urllib.error.URLError as e:
        sys.exit(f"Could not reach n8n: {e.reason}")
    print("status:", status)
    print("response:", text)


if __name__ == "__main__":
    main()
