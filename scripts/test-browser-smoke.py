"""Browser smoke against an isolated, deliberately small Supabase HTTP fixture.

Run with Python Playwright and Chromium installed. No real credentials,
production data or Stripe calls. A separate local Vite process must use the
fixture URL and dummy publishable key (see docs/STAGING_CHECKLIST.md).
"""
import base64
import json
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect

APP = "http://127.0.0.1:3100"
BACKEND = "http://127.0.0.1:54329"
UID = "00000000-0000-4000-8000-000000000001"
NOW = datetime.now(timezone.utc).isoformat()
USER = {"id": UID, "email": "smoke@example.invalid", "aud": "authenticated", "role": "authenticated",
        "app_metadata": {"provider": "email", "providers": ["email"]}, "user_metadata": {}, "created_at": NOW, "email_confirmed_at": None}
def b64(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")
TOKEN = ".".join([b64({"alg":"HS256","typ":"JWT"}), b64({"sub":UID,"role":"authenticated","aud":"authenticated","exp":int(time.time())+3600}), "fixture"])
AUTH = {"password": None, "confirmation": False, "recovery": False, "resent": False}

def session():
    return {"access_token":TOKEN,"token_type":"bearer","expires_in":3600,"refresh_token":"fixture-refresh","user":USER}

TABLES = {
    "agendas": [{"id":str(uuid.uuid4()),"user_id":UID,"name":"Home","color":"#8b5cf6","icon":"Home","created_at":NOW}],
    "events": [], "notifications": [], "activity_logs": [],
    "organization_members": [], "agenda_permissions": [],
    "profiles": [{"id":UID,"display_name":"Smoke user","default_density":"comfortable","default_view":"month","dark_mode":False,"notifications_enabled":False,"notification_lead_times":[15],"timezone":"UTC"}],
    "subscriptions":[{"id":str(uuid.uuid4()),"user_id":UID,"plan":"business","status":"active","seats":5}],
    "subscription_events": [], "billing_transactions": [], "payment_transactions": [],
}
UNEXPECTED = []
class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def reply(self, value=None, status=200):
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", APP)
        self.send_header("Access-Control-Allow-Headers", self.headers.get("Access-Control-Request-Headers", "authorization,apikey,content-type,x-client-info,prefer"))
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD")
        self.send_header("Access-Control-Expose-Headers", "Content-Range")
        self.send_header("Content-Type","application/json")
        self.end_headers()
        if value is not None: self.wfile.write(json.dumps(value).encode())
    def do_OPTIONS(self): self.reply()
    def do_GET(self): self.handle_api()
    def do_POST(self): self.handle_api()
    def do_PUT(self): self.handle_api()
    def do_PATCH(self): self.handle_api()
    def do_DELETE(self): self.handle_api()
    def handle_api(self):
        url=urlparse(self.path)
        path=url.path
        body=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))) or b"null")
        if self.headers.get("apikey") != "sb_publishable_smoke_test":
            return self.reply({"message":"Fixture key required"},401)
        if path=="/auth/v1/signup" and self.command=="POST":
            assert body["email"]==USER["email"]
            assert parse_qs(url.query).get("redirect_to")==[APP+"/verify-email"]
            AUTH["password"]=body["password"]; AUTH["confirmation"]=True
            return self.reply(USER)
        if path=="/auth/v1/resend":
            assert body["type"]=="signup" and body["email"]==USER["email"]
            assert parse_qs(url.query).get("redirect_to")==[APP+"/verify-email"]
            AUTH["resent"]=True
            return self.reply({})
        if path=="/auth/v1/recover":
            assert body["email"]==USER["email"]
            assert parse_qs(url.query).get("redirect_to")==[APP+"/reset-password"]
            AUTH["recovery"]=True
            return self.reply({})
        if path=="/auth/v1/verify":
            if body.get("token_hash")=="fixture-confirm" and body.get("type")=="signup" and AUTH["confirmation"]:
                AUTH["confirmation"]=False; USER["email_confirmed_at"]=NOW
                return self.reply(session())
            if body.get("token_hash")=="fixture-recovery" and body.get("type")=="recovery" and AUTH["recovery"]:
                AUTH["recovery"]=False
                return self.reply(session())
            return self.reply({"msg":"Expired link","error_code":"otp_expired"},403)
        if path=="/auth/v1/token" and self.command=="POST":
            if body.get("email")!=USER["email"] or body.get("password")!=AUTH["password"]:
                return self.reply({"msg":"Invalid fixture login","error_code":"invalid_credentials"},400)
            if not USER["email_confirmed_at"]:
                return self.reply({"msg":"Email not confirmed","error_code":"email_not_confirmed"},400)
            return self.reply(session())
        if self.headers.get("Authorization") != "Bearer "+TOKEN:
            return self.reply({"message":"Unauthorized"},401)
        if path=="/auth/v1/user":
            if self.command=="PUT":
                AUTH["password"]=body["password"]
            return self.reply(USER)
        if path=="/auth/v1/logout": return self.reply(status=204)
        if path=="/rest/v1/rpc/is_platform_owner": return self.reply(False)
        if path=="/rest/v1/rpc/claim_org_invitations": return self.reply(0)
        table=path.removeprefix("/rest/v1/")
        if table not in TABLES:
            UNEXPECTED.append((self.command,path))
            return self.reply({"message":"Fixture does not implement "+path},501)
        rows=TABLES[table]
        params=parse_qs(url.query)
        matches=[row for row in rows if all(str(row.get(key))==items[0][3:] for key,items in params.items() if items[0].startswith("eq."))]
        if self.command=="POST":
            added=[]
            for item in body if isinstance(body,list) else [body]:
                row={"id":str(uuid.uuid4()),"created_at":NOW,**item}
                rows.append(row); added.append(row)
            matches=added
        if self.command=="PATCH":
            for row in matches: row.update(body)
        if self.command=="DELETE":
            for row in matches: rows.remove(row)
        if self.command!="GET" and "return=representation" not in self.headers.get("Prefer",""):
            return self.reply(status=204)
        if "application/vnd.pgrst.object+json" in self.headers.get("Accept",""):
            return self.reply(matches[0] if matches else None)
        return self.reply(matches)

def smoke():
    server=ThreadingHTTPServer(("127.0.0.1",54329),Fixture)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            options={"headless":True}
            if os.getenv("CHROMIUM_PATH"): options["executable_path"]=os.environ["CHROMIUM_PATH"]
            browser=p.chromium.launch(**options)
            context=browser.new_context(viewport={"width":1440,"height":900}, timezone_id="UTC")
            # No third-party calls; only localhost fixture and local application.
            context.route("**/*",lambda route: route.continue_() if route.request.url.startswith((APP+"/",BACKEND+"/")) else route.abort())
            context.add_init_script("localStorage.setItem('omni_agenda_notif_prompted','1')")
            page=context.new_page()
            errors=[]
            server_fn_responses=[]
            page.on("response", lambda response: server_fn_responses.append(response) if "/_serverFn/" in response.url and response.url.startswith(APP+"/") else None)
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(APP+"/app")
            expect(page.get_by_role("heading",name="Welcome back")).to_be_visible(timeout=60000)
            page.get_by_role("button",name="Sign up",exact=True).click()
            page.get_by_label("Display name").fill("Smoke user")
            page.get_by_label("Email",exact=True).fill(USER["email"])
            page.get_by_label("Password",exact=True).fill("Smoke-only-2026!")
            page.get_by_role("button",name="Create account",exact=True).click()
            expect(page.get_by_role("heading",name="Verify your email")).to_be_visible()
            expect(page.get_by_text("Check your inbox",exact=False)).to_be_visible()
            page.get_by_role("button",name="Resend confirmation email").click()
            expect(page.get_by_text("Check your inbox",exact=False)).to_be_visible()
            assert AUTH["resent"]
            page.get_by_role("button",name="Back to sign in").click()
            page.get_by_label("Password",exact=True).fill("Smoke-only-2026!")
            page.get_by_role("button",name="Sign in",exact=True).click()
            expect(page.get_by_role("heading",name="Verify your email")).to_be_visible()
            page.goto(APP+"/app")
            expect(page.get_by_role("heading",name="Welcome back")).to_be_visible()
            page.goto(APP+"/verify-email#token_hash=bogus&type=signup")
            page.get_by_role("button",name="Confirm email").click()
            expect(page.get_by_role("alert")).to_contain_text("invalid or expired")
            page.goto(APP+"/auth")
            page.goto(APP+"/verify-email#token_hash=fixture-confirm&type=signup")
            page.get_by_role("button",name="Confirm email").click()
            expect(page.get_by_placeholder("Search events across all agendas...")).to_be_visible(timeout=60000)
            expect(page.get_by_text("Home",exact=True).first).to_be_visible()
            page.get_by_role("button",name="Add Agenda").click()
            page.get_by_label("Name",exact=True).fill("Smoke agenda")
            page.get_by_role("button",name="Create",exact=True).click()
            expect(page.get_by_text("Smoke agenda",exact=True).first).to_be_visible()
            page.get_by_text("Smoke agenda",exact=True).first.click()
            page.get_by_role("button",name="Quick Action").click()
            page.get_by_role("menuitem",name="New Event").click()
            page.get_by_label("Title",exact=True).fill("Smoke event")
            page.get_by_role("button",name="Create",exact=True).click()
            expect(page.get_by_text("Smoke event",exact=True).first).to_be_visible()
            assert len(TABLES["events"])==1
            event=TABLES["events"][0]
            assert event["agenda_id"]==TABLES["agendas"][-1]["id"]
            search=page.get_by_placeholder("Search events across all agendas...")
            search.fill("no-match-987")
            expect(page.get_by_text("Smoke event",exact=True)).to_have_count(0)
            search.clear()
            expect(page.get_by_text("Smoke event",exact=True).first).to_be_visible()
            page.get_by_text("Smoke event",exact=True).first.click()
            page.get_by_label("Title",exact=True).fill("Smoke edited")
            page.get_by_role("button",name="Save",exact=True).click()
            expect(page.get_by_text("Smoke edited",exact=True).first).to_be_visible()
            assert event["title"]=="Smoke edited"
            page.get_by_role("button",name="Account").click()
            page.get_by_role("menuitem",name="Profile & preferences").click()
            expect(page.get_by_role("heading",name="Profile & preferences")).to_be_visible()
            page.get_by_label("Display name").fill("Smoke saved")
            page.get_by_role("button",name="Save changes").click()
            expect(page.get_by_text("Saved",exact=True)).to_be_visible()
            assert TABLES["profiles"][0]["display_name"]=="Smoke saved"
            page.reload()
            expect(page.get_by_label("Display name")).to_have_value("Smoke saved")
            page.get_by_role("button",name="Sign out").click()
            expect(page.get_by_role("heading",name="Welcome back")).to_be_visible()
            page.goto(APP+"/app")
            expect(page.get_by_role("heading",name="Welcome back")).to_be_visible()
            page.get_by_role("button",name="Forgot password?").click()
            page.get_by_label("Email",exact=True).fill(USER["email"])
            page.get_by_role("button",name="Send recovery email").click()
            expect(page.get_by_role("status")).to_contain_text("If an account exists")
            assert AUTH["recovery"]
            page.goto(APP+"/reset-password")
            expect(page.get_by_role("alert")).to_contain_text("invalid or expired")
            expect(page.get_by_label("New password",exact=True)).to_have_count(0)
            page.goto(APP+"/auth")
            page.goto(APP+"/reset-password#token_hash=fixture-recovery&type=recovery")
            page.get_by_role("button",name="Continue password recovery").click()
            page.get_by_label("New password",exact=True).fill("New-smoke-2026!")
            page.get_by_label("Confirm new password",exact=True).fill("Wrong-smoke-2026!")
            page.get_by_role("button",name="Update password").click()
            expect(page.get_by_role("alert")).to_contain_text("Passwords do not match")
            page.get_by_label("Confirm new password",exact=True).fill("New-smoke-2026!")
            page.get_by_role("button",name="Update password").click()
            expect(page.get_by_role("status")).to_contain_text("Your password has been updated")
            page.get_by_role("link",name="Back to sign in").click()
            page.get_by_label("Email",exact=True).fill(USER["email"])
            page.get_by_label("Password",exact=True).fill("Smoke-only-2026!")
            page.get_by_role("button",name="Sign in",exact=True).click()
            expect(page.get_by_role("alert")).to_contain_text("Unable to sign in")
            page.get_by_label("Password",exact=True).fill("New-smoke-2026!")
            page.get_by_role("button",name="Sign in",exact=True).click()
            expect(page.get_by_placeholder("Search events across all agendas...")).to_be_visible()
            page.goto(APP+"/reset-password")
            expect(page.get_by_label("New password",exact=True)).to_have_count(0)
            expect(page.get_by_role("alert")).to_contain_text("invalid or expired")
            # Replay a genuine same-origin RPC request with forged cross-site
            # browser metadata: it must be rejected before execution.
            assert server_fn_responses, "No TanStack server-function requests observed"
            valid = next((r for r in server_fn_responses if r.ok and r.request.method == "GET"), None)
            assert valid is not None, "No successful same-origin RPC observed"
            rejected = context.request.get(valid.url, headers={"Sec-Fetch-Site":"cross-site", "Origin":"https://attacker.example.invalid", "Authorization":"Bearer "+TOKEN, "x-tsr-serverFn":"true"})
            assert rejected.status == 403, f"CSRF expected 403, received {rejected.status}"
            rejected_without_metadata = context.request.get(valid.url, headers={"Authorization":"Bearer "+TOKEN, "x-tsr-serverFn":"true"})
            assert rejected_without_metadata.status == 403, f"Missing origin expected 403, got {rejected_without_metadata.status}"
            assert not errors, errors
            assert not UNEXPECTED, UNEXPECTED
            browser.close()
            print("Browser smoke passed: signup, resend, confirmation, protected routes, agenda/event/profile, recovery, password update and new login.")
    finally:
        server.shutdown()
        server.server_close()

if __name__=="__main__":
    smoke()
    import subprocess
    import sys
    from pathlib import Path
    subprocess.run([sys.executable, str(Path(__file__).with_name("test-mobile-layout.py"))], check=True)
