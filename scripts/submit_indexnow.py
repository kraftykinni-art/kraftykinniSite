"""Send every URL in the live sitemap to IndexNow. Run AFTER the site has deployed.
Usage: python scripts/submit_indexnow.py            (submit)
       python scripts/submit_indexnow.py --dry-run  (only list the URLs)
"""
import json, re, sys, urllib.request

HOST = "kraftykinni.in"
KEY = "040d8a9e8ece488386531278abb71dff"
KEY_URL = f"https://{HOST}/{KEY}.txt"
UA = {"User-Agent": "kraftykinni-indexnow/1.0"}

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read().decode("utf-8")

urls = re.findall(r"<loc>\s*(.*?)\s*</loc>", get(f"https://{HOST}/sitemap.xml"))
print(f"{len(urls)} URLs in the sitemap")
if "--dry-run" in sys.argv:
    print("\n".join(urls))
    sys.exit(0)

if not urls:
    sys.exit("No URLs found, nothing sent.")
if get(KEY_URL).strip() != KEY:
    sys.exit(f"Key file at {KEY_URL} does not match, nothing sent.")

body = json.dumps({"host": HOST, "key": KEY, "keyLocation": KEY_URL, "urlList": urls}).encode()
req = urllib.request.Request("https://api.indexnow.org/indexnow", data=body,
                             headers={**UA, "Content-Type": "application/json; charset=utf-8"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        print("HTTP", r.status, "- received" if r.status == 200 else "- accepted, key check pending")
except urllib.error.HTTPError as e:
    sys.exit(f"HTTP {e.code}: {e.read().decode(errors='replace')}")
