#!/usr/bin/env python3
"""Return form + approver simulator for Module 3 (standard library only).

send:   one return request to Module 3a with the secret header X-Returns-Secret (RETURNS_WEBHOOK_SECRET, read
        from .env and never printed).
open:   GET a decision link like a browser (prints the status and the page text, not the link).
decide: POST the decision form like a browser. --twice sends two POSTs at the same moment.

Examples (run from the project root):
  python tests/module-3/send_return.py send --order T3001 --sku FTW-RS-005 --reason "The sole arrived torn"
  python tests/module-3/send_return.py send ... --ref test-rr-dup-1            (send twice = duplicate)
  python tests/module-3/send_return.py send ... --bad-secret                   (n8n should refuse: 403)
  python tests/module-3/send_return.py send ... --test-url                     (the editor's test listener)
  python tests/module-3/send_return.py open  "<approve or reject url>"
  python tests/module-3/send_return.py decide "<url>" --name Asha [--reason "..."] [--twice]
References default to test-rr-<random>, so test rows are easy to find. Links are never printed.
"""
import argparse, html, json, os, re, sys, threading, urllib.error, urllib.parse, urllib.request, uuid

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


def call(req):
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def page_text(body):
    """The visible text of an HTML page (n8n wraps it in an iframe srcdoc, so unescape once more)."""
    m = re.search(r'srcdoc="([^"]*)"', body)
    if m:
        body = html.unescape(m.group(1))
    body = re.sub(r"(?s)<(style|script).*?</\1>", "", body)
    body = re.sub(r'(?i)<input[^>]*type="hidden"[^>]*>', "", body)      # never print the token
    text = html.unescape(re.sub(r"<[^>]+>", " ", body))
    return re.sub(r"\s+", " ", text).strip()


def link_parts(url):
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    return q.get("token", [""])[0], q.get("action", [""])[0]


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description="Module 3 return request / decision simulator.")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("send")
    s.add_argument("--order", required=True); s.add_argument("--sku", required=True); s.add_argument("--reason", required=True)
    s.add_argument("--email", default="priya.sharma@example.com"); s.add_argument("--resolution", default="refund")
    s.add_argument("--info", default=""); s.add_argument("--ref"); s.add_argument("--body")
    s.add_argument("--bad-secret", action="store_true"); s.add_argument("--base", default="http://localhost:5679")
    s.add_argument("--test-url", action="store_true", help="send to /webhook-test/ (the editor's 'Execute workflow' listener)")
    o = sub.add_parser("open"); o.add_argument("url")
    d = sub.add_parser("decide"); d.add_argument("url"); d.add_argument("--name", default="Asha")
    d.add_argument("--reason", default=""); d.add_argument("--twice", action="store_true")
    d.add_argument("--base", default="http://localhost:5679")
    a = p.parse_args()

    if a.cmd == "send":
        secret = read_env(os.path.join(ROOT, ".env")).get("RETURNS_WEBHOOK_SECRET", "")
        if not secret:
            sys.exit("RETURNS_WEBHOOK_SECRET is missing from .env")
        body = a.body.encode() if a.body else json.dumps({
            "request_reference": a.ref or f"test-rr-{uuid.uuid4().hex[:10]}", "customer_email": a.email,
            "order_number": a.order, "sku": a.sku, "reason": a.reason, "requested_resolution": a.resolution,
            "additional_info": a.info}).encode()
        path = "webhook-test" if a.test_url else "webhook"
        req = urllib.request.Request(f"{a.base}/{path}/return-requests", data=body, method="POST",
                                     headers={"Content-Type": "application/json", "X-Returns-Secret": "wrong" if a.bad_secret else secret})
        status, text = call(req)
        print("status", status)
        try:
            print(json.dumps(json.loads(text), ensure_ascii=False, indent=2))
        except ValueError:
            print(text[:500])
    elif a.cmd == "open":
        status, text = call(urllib.request.Request(a.url, method="GET"))
        print("status", status)
        print(page_text(text)[:1500])
    else:
        token, action = link_parts(a.url)
        base = a.url.split("/webhook/")[0]
        form = urllib.parse.urlencode({"token": token, "action": action, "name": a.name, "reason": a.reason}).encode()
        mk = lambda: urllib.request.Request(f"{base}/webhook/refund-decision", data=form, method="POST",
                                            headers={"Content-Type": "application/x-www-form-urlencoded"})
        results = []
        if a.twice:
            ts = [threading.Thread(target=lambda: results.append(call(mk()))) for _ in range(2)]
            [t.start() for t in ts]; [t.join() for t in ts]
        else:
            results.append(call(mk()))
        for status, text in results:
            print("status", status, "|", page_text(text)[:600])


if __name__ == "__main__":
    main()
