"""Run in a fresh process with python -B -m unittest test_security."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

temp = tempfile.TemporaryDirectory()
root = Path(temp.name)
os.environ.update(DATABASE_URL=f"sqlite:///{root.as_posix()}/test.db",
                  SETUP_KEY="temporary-test-setup-key", USE_CLOUD_STORAGE="false",
                  PHOTOS_DIR=str(root / "photos"), PDFS_DIR=str(root / "pdfs"),
                  PRODUCTION="false", AUTO_BACKUP="false", BACKUP_DIR=str(root / "backups"), GEMINI_API_KEY="")
from app.main import app
from app.database import Base, engine, SessionLocal
from app.models.admin import AdminUser
from app.services import booking_service, ai_analytics_service


def tearDownModule():
    engine.dispose()
    temp.cleanup()


class AppCase(unittest.TestCase):
    def setUp(self):
        self.assertEqual(Path(engine.url.database), root / "test.db")
        Base.metadata.drop_all(engine)
        Base.metadata.create_all(engine)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.key = {"X-Setup-Key": os.environ["SETUP_KEY"]}
        self.password = "temporary-pass-123"
        self.payload = {"stall": {"stallName": "North"},
                        "owner": {"username": "admin", "password": self.password}}

    def request(self, method, path, headers=None, status=200, **kwargs):
        response = self.client.request(method, path, headers=headers, **kwargs)
        self.assertEqual(response.status_code, status, (path, response.text[:200]))
        return response

    def bootstrap(self):
        res = self.request("POST", "/api/setup/init", self.key, json=self.payload)
        self.admin = {"Authorization": "Bearer " + res.json()["access_token"]}
        self.request("POST", "/api/admin/owners", self.admin,
                     json={"username": "north", "password": self.password})
        self.request("POST", "/api/stalls/", self.admin, json={"stallName": "South",
                     "admin": {"username": "south", "password": self.password}})
        self.second = {**self.admin, "X-Stall-Id": "2"}
        login = self.request("POST", "/api/admin/login",
                             data={"username": "north", "password": self.password})
        self.owner = {"Authorization": "Bearer " + login.json()["access_token"]}


class Security(AppCase):
    def test_public_access(self):
        for method, path in [("GET", "/api/bookings/"), ("GET", "/api/bookings/search?q=x"),
                             ("POST", "/api/bookings/"), ("PATCH", "/api/bookings/x/pay"),
                             ("PATCH", "/api/bookings/x/cancel"), ("GET", "/api/stalls/"),
                             ("GET", "/api/admin/active-owners")]:
            self.request(method, path, status=401)
        self.request("POST", "/api/setup/init", status=403, json=self.payload)
        self.assertIn(self.client.post("/api/admin/register", json={}).status_code, (404, 405))
        self.bootstrap()
        self.request("POST", "/api/setup/init", self.key, status=409, json=self.payload)
        self.assertNotIn("North", self.client.get("/api/setup/status").text)

    def test_permissions(self):
        self.bootstrap()
        for method, path in [("GET", "/api/admin/owners"), ("POST", "/api/admin/owners"),
                             ("PUT", "/api/admin/owners/1"), ("DELETE", "/api/admin/owners/1"),
                             ("POST", "/api/stalls/"), ("POST", "/api/admin/ai/api-key"),
                             ("DELETE", "/api/admin/bookings/x"), ("PUT", "/api/stalls/2")]:
            self.request(method, path, self.owner, 403, json={})
        self.request("GET", "/api/bookings/", {**self.owner, "X-Stall-Id": "2"}, 403)
        self.request("PUT", "/api/admin/owners/2", self.admin, 403, json={"role": "superadmin"})
        self.request("GET", "/api/stalls/2", self.owner, 404)
        self.assertEqual(self.client.get("/api/admin/active-owners", headers=self.owner).json(), ["north"])

    @patch.object(booking_service, "generate_marathi_pdf", return_value={"pdfUrl": "/uploads/pdfs/test.pdf"})
    def test_booking_isolation(self, pdf):
        self.bootstrap()
        (root / "pdfs" / "test.pdf").write_bytes(b"test")
        for headers, customer, stall in [(self.owner, "Alpha", "North"), (self.second, "Beta", "South")]:
            data = {"customerName": customer, "mobileNumber": "0000000000",
                    "totalAmount": 100, "advanceAmount": 10, "statueNumber": "1"}
            result = self.request("POST", "/api/bookings/", headers, json=data).json()
            self.assertTrue(result["success"])
            self.assertEqual(pdf.call_args.args[0]["stallName"], stall)
        foreign = result["bookingId"]
        link = result["pdfUrl"]
        self.request("GET", link)
        with patch("app.routers.files.time.time", return_value=9999999999):
            self.request("GET", link, status=404)
        self.request("GET", link.replace("/2/", "/1/"), status=404)
        self.request("GET", "/uploads/pdfs/test.pdf", status=404)
        for path in ["/api/bookings/", "/api/admin/bookings", "/api/admin/export/csv"]:
            body = self.request("GET", path, self.admin if "export" in path else self.owner).text
            self.assertIn("Alpha", body)
            self.assertNotIn("Beta", body)
        self.assertEqual(self.request("GET", "/api/admin/stats", self.admin).json()["total_bookings"], 1)
        with SessionLocal() as db:
            db.info["stall_id"] = 1
            self.assertEqual(ai_analytics_service.get_stall_metrics_snapshot(db)["totalBookings"], 1)
        self.assertFalse(self.request("GET", "/api/bookings/search?q=Beta", self.owner).json()["success"])
        for action in ("pay", "cancel"):
            res = self.request("PATCH", f"/api/bookings/{foreign}/{action}", self.owner, json={})
            self.assertFalse(res.json()["success"])
        self.request("PUT", f"/api/admin/bookings/{foreign}", self.owner, 404, json={})
        self.request("DELETE", f"/api/admin/bookings/{foreign}", self.admin, 404)
        own = self.client.get("/api/bookings/", headers=self.owner).json()["bookings"][0]["bookingId"]
        self.request("PUT", f"/api/admin/bookings/{own}", self.owner,
                     json={"stall_id": 2, "bookingId": "changed"})
        self.assertIn(own, self.client.get("/api/bookings/", headers=self.owner).text)
        self.request("PATCH", f"/api/bookings/{own}/pay", self.owner,
                     json={"paidAmount": 10, "finalPaymentOwner": "south"})
        row = self.client.get("/api/bookings/", headers=self.owner).json()["bookings"][0]
        self.assertEqual((row["bookedByOwner"], row["finalPaymentOwner"]), ("north", "north"))

    def test_upgrade_and_recovery(self):
        from manage_access import assign, reset_password, upgrade_schema
        self.bootstrap()
        upgrade_schema()
        with SessionLocal() as db:
            user = db.get(AdminUser, 2)
            user.stall_id = None
            user.is_active = False
            old_hash = user.hashed_password
            db.commit()
            with self.assertRaises(SystemExit):
                assign(db, 1, [], [], True)
            self.assertIsNone(user.stall_id)
            assign(db, 1, ["north"], [], False)
            self.assertEqual(user.stall_id, 1)
            with patch("manage_access.getpass", return_value="my-new-password"):
                reset_password(db, "north")
            self.assertNotEqual(old_hash, user.hashed_password)
            self.assertFalse(user.is_active)
        self.request("GET", "/api/admin/me", self.owner, 401)

    def test_restart_and_revocation(self):
        self.bootstrap()
        self.request("POST", "/api/admin/change-password", self.admin,
                     json={"current_password": self.password, "new_password": "replacement-password"})
        self.request("GET", "/api/admin/me", self.admin, 401)
        with SessionLocal() as db:
            db.get(AdminUser, 2).is_active = False
            db.commit()
        with TestClient(app) as restarted:
            self.assertEqual(restarted.get("/api/admin/me", headers=self.owner).status_code, 401)
            for password, code in [(self.password, 401), ("replacement-password", 200)]:
                self.assertEqual(restarted.post("/api/admin/login", data={
                    "username": "admin", "password": password}).status_code, code)


class Accounting(AppCase):
    def setUp(self):
        super().setUp()
        self.bootstrap()
        self.pdf = patch.object(booking_service, 'generate_marathi_pdf',
                                return_value={'pdfUrl': '/uploads/pdfs/test.pdf'}).start()
        self.addCleanup(patch.stopall)
        self.base = dict(customerName='Demo', mobileNumber='0000000000', statueNumber='7',
                         bookingDate='01/01/2020', totalAmount=1000, advanceAmount=200,
                         paymentMode='Cash')
        self.code = self.request('POST', '/api/bookings/', self.owner, json=self.base).json()['bookingId']
        self.url = f'/api/bookings/{self.code}'

    def stats(self, query=''):
        return self.request('GET', '/api/admin/stats' + query, self.admin).json()

    def test_review(self):
        for path in ["/api/admin/stats", "/api/admin/export/csv", "/api/dashboard/activity", "/api/admin/ai/insights"]:
            self.request("GET", path, self.owner, 403)
        self.request("PUT", "/api/operations/inventory", self.owner, 403, json={"number":"N"})
        body = dict(refundAmount=50, cancellationReason="return")
        self.assertTrue(self.request("PATCH", self.url+"/cancel", self.owner, json=body).json()["pending"])
        self.assertEqual(self.stats()["cancelled_count"], 0)
        self.request("PATCH", self.url+"/cancel", self.owner, 409, json=body)
        path = "/api/dashboard/reviews/1?accept=true"
        self.request("POST", path, self.owner, 403)
        self.request("POST", path, self.second, 404)
        self.request("POST", path, self.admin)
        self.request("POST", path, self.admin, 404)
        self.assertEqual(self.stats()["refunds"], 50)
        self.request("POST", self.url+"/refund", self.owner, json=dict(refundAmount=25, refundMode="CASH",reason="extra"))
        self.request("POST", "/api/dashboard/reviews/2?accept=false", self.admin)
        self.assertEqual(self.stats()["refunds"], 50)
        self.assertEqual(self.request("GET","/api/dashboard/activity",self.admin).json()[0]["action"],"DECLINED_REFUND")

    def test_explorer_and_transfer(self):
        path = "/api/dashboard/bookings?q=demo&category=outstanding"
        self.request("GET", path, self.owner, 403)
        self.assertEqual(self.request("GET", path, self.admin).json()["rows"][0]["id"], self.code)
        path = "/api/operations/transfer?target=2&number="
        self.request("POST",path+"7",self.admin,409)
        self.request("PUT","/api/operations/inventory",self.admin,json={"number":"X","price":500})
        self.request("POST",path+"X",self.owner,403)
        self.request("POST",path+"X",self.admin)
        self.request("POST",path+"X",self.admin,409)
        self.assertEqual(self.request("GET","/api/operations/inventory",self.second).json()[0]["price"],500)

    def test_dashboard(self):
        path = "/api/dashboard/overview"
        self.request("POST", "/api/bookings/", self.second, json={**self.base, "advanceAmount": 75})
        rows = self.request("GET", path, self.admin).json()["rows"]
        self.assertEqual([r["net"] for r in rows], [20000, 7500])
        self.assertEqual(len(self.request("GET", path, self.owner).json()["rows"]), 1)
        self.request("GET", path+"?stall=2", self.owner, 403)
        self.request("GET", "/api/dashboard/users", self.owner, 403)
        self.assertEqual(len(self.request("GET", "/api/dashboard/users", self.admin).json()), 3)
        self.assertEqual(self.request("GET", path+"?end=2020-01-01", self.admin).json()["rows"][0]["net"], 0)
        path = "/api/dashboard/closing/" + self.stats()["daily"]["date"]
        self.request("PUT", path, self.owner, 403, json={"counted":200})
        self.request("PUT", path, self.admin, 422, json={"counted":150})
        def submit(amount):
            row = self.request("PUT", path, self.admin, json={"counted":amount}).json()
            return {"submitted":row["submittedAt"][:-1]}
        counts = path.replace("closing","counts")
        self.request("PUT",counts,self.owner,json={"counted":200})
        self.assertEqual(self.request("GET",counts,self.admin).json()[0]["counted"],200)
        self.assertFalse(self.request("GET",counts,self.second).json())
        version = submit(200)
        self.request("PUT",counts,self.owner,409,json={"counted":225})
        self.assertIsNone(self.request("GET", path, self.second).json())
        self.request("PATCH", self.url+"/pay", self.owner, json={"paidAmount":25, "finalPaymentMode":"Cash"})
        self.request("POST", path+"/approve", self.admin, 409, params=version)
        self.request("POST", path+"/approve", self.admin, params=submit(225))
        self.request("PUT", path, self.admin, 409, json={"counted":225})
        self.request("PATCH", self.url+"/pay", self.owner, 409, json={"paidAmount":10})

        correction = {"reason":"late receipt","approvedAt":self.request("GET",path,self.admin).json()["approvedAt"]}
        self.request("POST",path+"/reopen",self.owner,403,json=correction)
        self.request("POST",path+"/reopen",self.admin,json=correction)
        self.request("PATCH", self.url+"/pay", self.owner, json={"paidAmount":10})

    def test_mixed_payments_and_refunds(self):
        payload = dict(paidAmount='300.05', finalPaymentMode='UPI', requestId='installment-1', expectedNet=200)
        for _ in range(2):
            result = self.request('PATCH', self.url+'/pay', self.admin, json=payload).json()['booking']
            self.assertEqual(result['balanceAmount'], 499.95)
            self.assertEqual(len(result['transactions']), 2)
        stats = self.stats()
        self.assertEqual(stats['total_cash_received'], 200)
        self.assertEqual(stats['total_upi_received'], 300.05)
        self.assertEqual({o['name']: o['total'] for o in stats['owner_stats']},
                         {'north': 200, 'admin': 300.05})
        self.assertEqual(stats['daily']['total'], 500.05)
        self.assertEqual(self.stats('?day=2020-01-01')['daily']['total'], 0)
        self.request('PATCH', self.url+'/pay', self.owner, json=dict(paidAmount=499.95, finalPaymentMode='BANK'))
        self.assertEqual(self.stats()['paid_count'], 1)
        self.request('PATCH', self.url+'/cancel', self.admin,
                     json=dict(refundAmount=250, refundMode='UPI', cancellationReason='return'))
        self.request('POST', self.url+'/refund', self.admin,
                     json=dict(refundAmount=100, refundMode='CASH', reason='adjustment'))
        self.request('POST', self.url+'/refund', self.admin, 422,
                     json=dict(refundAmount=650.01, refundMode='CASH', reason='excess'))
        stats = self.stats()
        self.assertEqual((stats['gross'], stats['refunds'], stats['retained']), (1000, 350, 650))
        self.assertEqual((stats['total_business_value'], stats['total_pending_balance']), (0, 0))
        self.assertEqual((stats['daily']['cash'], stats['daily']['upi'], stats['daily']['bank']),
                         (100, 50.05, 499.95))
        self.assertEqual(stats['daily']['total'], 650)
        self.assertEqual(self.pdf.call_args.args[0]['refundedAmount'], 350)
        with SessionLocal() as db:
            db.info['stall_id'] = 1
            metrics = ai_analytics_service.get_stall_metrics_snapshot(db)
            self.assertEqual((metrics['todayTotal'], metrics['collectionRate']), (650, 0))
        self.assertEqual(self.request('GET', '/api/admin/stats', self.second).json()['daily']['total'], 0)

    def test_invalid_amounts_and_admin_edits(self):
        for amount in [None, 0, -1, 801, 2.001]:
            self.request('PATCH', self.url+'/pay', self.owner, 422, json={'paidAmount': amount})
        for amount in [-1, 1001, 1.231]:
            self.request('POST', '/api/bookings/', self.owner, 422,
                         json={**self.base, 'advanceAmount': amount, 'statueNumber': '8'})
        self.request('PATCH', self.url+'/cancel', self.admin, 422, json={'refundAmount': 201})
        self.request('POST', self.url+'/refund', self.admin, 409,
                     json=dict(refundAmount=1, refundMode='CASH', reason='active'))
        admin_url = '/api/admin/bookings/'+self.code
        for field in [{'advanceAmount': 0}, {'bookingStatus': 'CANCELLED'}]:
            self.request('PUT', admin_url, self.admin, 409, json=field)
        self.request('DELETE', admin_url, self.admin, 409)
        self.assertEqual(self.stats()['total_received'], 200)

    def test_legacy_and_ist_midnight(self):
        from app.models.booking import Payment
        from datetime import datetime
        with SessionLocal() as db:
            db.query(Payment).delete()
            db.commit()
        self.assertEqual(self.stats()['opening'], 200)
        self.assertEqual(self.stats()['daily']['total'], 0)
        self.request('PATCH', self.url+'/pay', self.owner, json={'paidAmount': 25})
        with SessionLocal() as db:
            rows = db.query(Payment).order_by(Payment.id).all()
            self.assertEqual([p.kind for p in rows], ['OPENING', 'PAYMENT'])
            self.assertIsNone(rows[0].collector)
            rows[1].occurred_at = datetime(2025, 1, 1, 18, 30)
            db.commit()
        self.assertEqual(self.stats('?day=2025-01-01')['daily']['total'], 0)
        self.assertEqual(self.stats('?day=2025-01-02')['daily']['total'], 25)
        self.assertEqual(self.stats()['total_received'], 225)

    def test_no_refund_and_daily_report(self):
        from app.models.booking import Payment
        from datetime import datetime
        with SessionLocal() as db:
            db.query(Payment).one().occurred_at = datetime(2020, 1, 1)
            db.commit()
        self.request("PATCH", self.url + "/pay", self.owner, json={"paidAmount": 30})
        self.request("PATCH", self.url + "/cancel", self.admin, json={"refundAmount": 0})
        with patch.object(ai_analytics_service, "get_gemini_api_key", return_value=""):
            response = self.request("GET", "/api/admin/ai/insights", self.admin).json()
            english = self.request("GET", "/api/admin/ai/insights?language=en", self.admin).json()
            self.assertIn("Daily business report", english["dailyReportWhatsapp"])
            self.assertIn("₹30.00", english["dailyReportWhatsapp"])
            english_answer = self.request("POST", "/api/admin/ai/query", self.admin,
                                           json={"query":"What is today's collection?", "language":"en"}).json()
            self.assertIn("Today's business report", english_answer["answer"])
            marathi_answer = self.request("POST", "/api/admin/ai/query", self.admin,
                                           json={"query":"आजचे संकलन किती?", "language":"mr"}).json()
            self.assertIn("आजचा व्यवसाय अहवाल", marathi_answer["answer"])
        self.assertIn("₹30.00", response["dailyReportWhatsapp"])
        self.assertNotIn("₹230.00", response["dailyReportWhatsapp"])
        self.assertEqual(self.stats()["retained"], 230)
        self.assertEqual(self.stats()["total_pending_balance"], 0)
        self.request("PATCH", self.url + "/pay", self.owner, 409, json={"paidAmount": 5})

    def test_repeatable_import(self):
        from app.models.booking import Payment
        import manage_access
        with SessionLocal() as db:
            db.query(Payment).delete()
            db.commit()
        with patch("sys.argv", ["manage_access.py", "import-balances"]):
            manage_access.main()
            manage_access.main()
        with SessionLocal() as db:
            opening = db.query(Payment).one()
            self.assertEqual((opening.kind, opening.amount_paise), ("OPENING", 20000))
        self.assertEqual(self.stats()["daily"]["total"], 0)

    def test_simultaneous_payments(self):
        from concurrent.futures import ThreadPoolExecutor

        def pay(_):
            client = TestClient(app)
            try:
                return client.patch(self.url+'/pay', headers=self.owner,
                                    json={'paidAmount': 100, 'expectedNet': 200}).status_code
            finally:
                client.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(pay, range(2))), [200, 409])
        self.assertEqual(self.stats()['total_received'], 300)


class Operations(AppCase):
    def setUp(self):
        super().setUp()
        self.bootstrap()
        self.pdf = patch.object(booking_service, 'generate_marathi_pdf',
                                return_value={'pdfUrl': '/uploads/pdfs/test.pdf'}).start()
        self.addCleanup(patch.stopall)
        self.data = dict(customerName='Example', mobileNumber='0000000000', statueNumber='A1',
                         totalAmount=500, advanceAmount=0)
        self.ops = '/api/operations'
        self.year = self.request("GET", self.ops + "/seasons", self.owner).json()["active"]

    def reserve(self, **changes):
        return self.request("POST", "/api/bookings/", self.owner, json={**self.data, **changes}).json()["bookingId"]

    def stock(self, headers=None):
        return self.request("GET", self.ops + "/inventory", headers or self.owner).json()

    def test_inventory_and_rollover(self):
        item = dict(number="a1", price=500, description="Small", blocked=True)
        self.request("PUT", self.ops + "/inventory", self.admin, json=item)
        self.request("POST", "/api/bookings/", self.owner, 409, json=self.data)
        self.request("PUT", self.ops + "/inventory", self.admin, json={**item, "blocked": False})
        code = self.reserve()
        self.assertEqual(self.stock()[0]["status"], "RESERVED")
        self.assertEqual(self.reserve(statueNumber=" a1 "), "")
        self.request("PUT", self.ops + "/inventory", self.admin, 409, json=item)
        self.assertEqual(self.stock(self.second), [])
        self.request("PATCH", f"/api/bookings/{code}/cancel", self.admin, json={})
        self.assertEqual(self.stock()[0]["status"], "AVAILABLE")
        old = self.reserve()
        url = self.ops + f"/seasons/{self.year+1}"
        self.request("PUT", url, self.owner, 403)
        self.request("PUT", url, self.admin)
        self.assertEqual(self.stock(), [])
        new = self.reserve()
        self.assertTrue(new.startswith(f"GB-{self.year+1}-"))
        archive = {**self.owner, "X-Season": str(self.year)}
        self.request("POST", "/api/bookings/", archive, 409, json=self.data)
        self.assertEqual(self.stock(archive)[0]["bookingId"], old)
        self.assertEqual(self.request("GET", "/api/admin/stats", {**self.admin,"X-Season":str(self.year)}).json()["total_bookings"], 2)
        self.assertEqual(self.request("GET", "/api/admin/stats", self.admin).json()["total_bookings"], 1)
        self.assertNotIn(old, self.request("GET", "/api/admin/export/csv", self.admin).text)
        self.assertEqual(self.request("GET", self.ops + "/seasons", self.second).json()["active"], self.year)

    def test_delivery_audit(self):
        code = self.reserve()
        url = self.ops + "/handover/" + code
        data = dict(status="DISPATCHED", expectedStatus="PENDING", method="DELIVERY",
                    scheduledAt="2026-09-01T12:15:00+05:30", note="Gate 2")
        self.request("PATCH", url, self.owner, 409, json=data)
        self.request("PATCH", url, self.second, 404, json=data)
        self.request("PUT", "/api/admin/bookings/" + code, self.owner, json={"customerName":"Updated"})
        self.request("PATCH", f"/api/bookings/{code}/pay", self.owner, json={"paidAmount":500})
        result = self.request("PATCH", url, self.owner, json=data).json()
        self.assertEqual(result["scheduledAt"], data["scheduledAt"])
        self.request("PATCH", url, self.owner, 409, json=data)
        self.request("PATCH", f"/api/bookings/{code}/cancel", self.admin, 409, json={})
        data.update(status="COMPLETED", expectedStatus="DISPATCHED")
        self.request("PATCH", url, self.owner, 422, json=data)
        data["recipient"] = "Customer"
        result = self.request("PATCH", url, self.owner, json=data).json()
        self.assertEqual(result["completedBy"], "north")
        self.assertEqual(self.stock()[0]["status"], "DELIVERED")
        self.request("PATCH", url, self.owner, 409, json=data)
        self.request("PUT", "/api/admin/bookings/" + code, self.owner, 409, json={"statueNumber":"B"})
        history = self.ops + "/history?bookingId=" + code
        events = self.request("GET", history, self.owner).json()
        self.assertEqual([e["action"] for e in events], ["HANDOVER", "HANDOVER", "PAYMENT", "EDIT", "CREATE"])
        self.assertEqual(events[3]["changes"]["customer_name"], ["Example", "Updated"])
        self.assertEqual(self.request("GET", history, self.second).json(), [])

    def test_pickup_and_deleted_reference(self):
        code = self.reserve()
        self.request("DELETE", "/api/admin/bookings/" + code, self.admin)
        self.assertEqual(self.request("GET", self.ops + "/history", self.owner).json()[0]["action"], "DELETE")
        new = self.reserve(advanceAmount=500)
        self.assertNotEqual(code, new)
        data = dict(status="READY", expectedStatus="PENDING", method="PICKUP")
        url = self.ops + "/handover/" + new
        self.request("PATCH", url, self.owner, json=data)
        data.update(status="COMPLETED", expectedStatus="READY", recipient="Customer")
        self.request("PATCH", url, self.owner, json=data)
        self.assertEqual(self.stock()[0]["status"], "DELIVERED")

    def test_backup_restore(self):
        import sqlite3
        from contextlib import closing
        from app.services import backup
        self.reserve(advanceAmount=100)
        (root / "photos" / "example.jpg").write_bytes(b"test picture")
        (root / "pdfs" / "example.pdf").write_bytes(b"test receipt")
        archive = backup.create(automatic=True)
        self.assertEqual(backup.create(automatic=True), archive)
        self.request("GET", self.ops + "/backup", self.owner, 403)
        self.assertTrue(self.request("GET", self.ops + "/backup", self.admin).json()["latest"])
        dest = root / "restored"
        backup.restore(archive, dest)
        with self.assertRaises(FileExistsError):
            backup.restore(archive, dest)
        with closing(sqlite3.connect(dest / "ganpati.db")) as restored:
            self.assertEqual(restored.execute("SELECT amount_paise FROM payments").fetchone()[0], 10000)
            self.assertEqual(restored.execute("SELECT action FROM booking_events").fetchone()[0], "CREATE")
        self.assertEqual((dest / "photos/example.jpg").read_bytes(), b"test picture")
        self.assertEqual((dest / "pdfs/example.pdf").read_bytes(), b"test receipt")

    def test_corrupted_archive_rejected(self):
        from zipfile import ZipFile
        from app.services import backup
        archive = root / "damaged.gbbackup"
        with ZipFile(archive, "w") as z:
            z.writestr("ganpati.db", "corrupt")
            z.writestr("manifest.json", '{"ganpati.db":"bad checksum"}')
        with self.assertRaises(ValueError):
            backup.restore(archive, root / "damaged")
        self.assertFalse((root / "damaged").exists())

    def test_concurrent_reservations(self):
        from concurrent.futures import ThreadPoolExecutor
        def reserve(number):
            return self.reserve(statueNumber=number)
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = list(pool.map(reserve, ("ABC", " abc ")))
        self.assertEqual(len([code for code in codes if code]), 1)
        self.assertEqual(len(self.stock()), 1)

    def test_legacy_upgrade(self):
        from sqlalchemy import create_engine, text
        from app.upgrade import upgrade
        legacy = create_engine("sqlite://")
        with legacy.begin() as conn:
            conn.execute(text("CREATE TABLE stalls(id INTEGER PRIMARY KEY)"))
            conn.execute(text("INSERT INTO stalls VALUES(1)"))
            conn.execute(text("CREATE TABLE bookings(id INTEGER PRIMARY KEY, booking_id TEXT, booking_date TEXT, created_timestamp TEXT, booking_status TEXT, statue_number TEXT)"))
            conn.execute(text("INSERT INTO bookings VALUES(1, 'GB-2023-0001', '01/09/2022', NULL, 'CANCELLED', 'A1')"))
        upgrade(legacy)
        upgrade(legacy)
        with legacy.connect() as conn:
            self.assertEqual(conn.execute(text("SELECT season, fulfillment FROM bookings")).one(), (2022, "CANCELLED"))
        legacy.dispose()


class ReleaseChecks(AppCase):
    def test_health_checks(self):
        from app.upgrade import MIGRATIONS
        self.request("GET", "/api/health/live")
        self.assertEqual(self.request("GET", "/api/health/ready").json()["schema"], len(MIGRATIONS))
        with patch("app.main.version", return_value=0):
            self.request("GET", "/api/health/ready", status=503)

    def test_database_rejects_duplicate_without_application_check(self):
        from app.models.booking import Booking
        from sqlalchemy.exc import IntegrityError
        self.bootstrap()
        with SessionLocal() as db:
            for i, number in enumerate(["A-1", " ａ-1 "]):
                db.add(Booking(stall_id=1, season=2026, booking_id=f"duplicate-{i}",
                               statue_number=number, booking_status="BOOKED", customer_name="sample",
                               mobile_number="0000000000", total_amount=100, advance_amount=0, balance_amount=100))
                if i:
                    with self.assertRaises(IntegrityError):
                        db.commit()
                    db.rollback()
                else:
                    db.commit()
            self.assertEqual(db.query(Booking).count(), 1)

    def test_migration_refuses_conflicting_legacy_data(self):
        from app.upgrade import upgrade, version
        from sqlalchemy import create_engine, text
        legacy = create_engine("sqlite://")
        with legacy.begin() as conn:
            conn.execute(text("CREATE TABLE bookings(id INTEGER PRIMARY KEY, stall_id INTEGER, booking_id TEXT, booking_date TEXT, created_timestamp TEXT, booking_status TEXT, statue_number TEXT)"))
            for i, number in enumerate(["A1", "a1"]):
                conn.execute(text("INSERT INTO bookings VALUES(:id, 1, :code, '01/09/2022', NULL, 'PAID', :num)"),
                             dict(id=i+1, code=str(i), num=number))
        with self.assertRaisesRegex(RuntimeError, "Duplicate active statues"):
            upgrade(legacy)
        with legacy.connect() as conn:
            self.assertEqual(version(conn), 0)
            self.assertEqual(conn.execute(text("SELECT count(*) FROM bookings")).scalar(), 2)
        legacy.dispose()

    def test_cloud_receipt_redirect_only_for_valid_links(self):
        self.bootstrap()
        with patch.object(booking_service, "generate_marathi_pdf", return_value={"pdfUrl":"https://example.invalid/pdfs/private.pdf"}):
            result = self.request("POST", "/api/bookings/", self.owner,
                                  json=dict(customerName="Test", mobileNumber="0000000000", statueNumber="77",
                                            totalAmount=100, advanceAmount=0)).json()
        link = result["pdfUrl"]
        self.assertNotIn("private.pdf", link)
        with patch("app.routers.files.get_s3_client") as get_client:
            sign = get_client.return_value.generate_presigned_url
            sign.return_value = "https://example.invalid/one-minute-link"
            self.request("GET", link+"x", status=404)
            sign.assert_not_called()
            response = self.request("GET", link, status=307, follow_redirects=False)
            self.assertEqual(response.headers["location"], sign.return_value)
            self.assertEqual(sign.call_args.kwargs["ExpiresIn"], 60)
            self.assertEqual(sign.call_args.kwargs["Params"]["Key"], "pdfs/private.pdf")


class StallTeams(AppCase):
    def setUp(self):
        super().setUp()
        self.bootstrap()
        self.manager = self.login("south")

    def login(self, username, password=None, status=200):
        res = self.request("POST", "/api/admin/login", status=status,
                           data={"username": username, "password": password or self.password})
        if status == 200:
            return {"Authorization": "Bearer " + res.json()["access_token"]}

    def test_stall_provisioning_and_directory(self):
        self.request("POST", "/api/stalls/", self.admin, 422, json={"stallName": "Missing"})
        for username, password, status in [("NORTH", self.password, 409), ("new", "bad", 422)]:
            self.request("POST", "/api/stalls/", self.admin, status,
                         json={"stallName": "Test", "admin": {"username":username,"password":password}})
        directory = self.request("GET", "/api/stalls/", self.admin).json()["stalls"]
        self.assertEqual(len(directory), 2)
        self.assertEqual(directory[0]["admins"], [])
        self.assertEqual(directory[1]["admins"][0]["username"], "south")
        self.assertEqual(directory[1]["activeUsers"], 1)
        self.assertNotIn("password", str(directory).lower())
        self.assertEqual(len(self.request("GET", "/api/stalls/", self.manager).json()["stalls"]), 1)
        user = self.request("GET", "/api/admin/me", self.manager).json()
        self.assertEqual((user["stall"]["id"], user["role"]), (2, "stall_admin"))

    def test_stall_admin_boundaries(self):
        member = {"username":"counter", "password":self.password, "stall_id":1}
        users = "/api/admin/owners"
        for role in ["stall_admin", "superadmin"]:
            self.request("POST", users, self.manager, 403, json={**member,"role":role})
        created = self.request("POST", users, self.manager, json=member).json()
        self.assertEqual((created["role"],created["stallId"]), ("owner",2))
        staff = self.login("counter")
        self.request("GET", users, staff, 403)
        self.request("GET", users, {**self.manager, "X-Stall-Id":"1"}, 403)
        self.request("POST", "/api/stalls/", self.manager, 403, json={})
        self.request("PUT", "/api/stalls/2", self.manager, 403, json={"isActive":False})
        self.request("PUT", "/api/stalls/1", self.manager, 403, json={"stallName":"X"})
        self.request("PUT", "/api/stalls/2", staff, 403, json={"stallName":"X"})
        self.request("PUT", "/api/stalls/2", self.manager, json={"stallName":"South edited"})
        self.request("PUT", "/api/operations/seasons/2030", self.manager)
        self.request("GET", "/api/operations/backup", self.manager, 403)
        self.request("PUT", users+"/2", self.manager, 404, json={"password":"newpassword123"})
        self.request("PUT", users+"/3", self.manager, 403, json={"role":"owner"})
        url = users + "/" + str(created["id"])
        self.request("PUT", url, self.manager, 403, json={"role":"stall_admin"})
        self.request("PUT", url, self.manager, json={"password":"newpassword123"})
        self.request("GET", "/api/admin/me", staff, 401)
        self.login("counter", "newpassword123")
        self.request("DELETE", url, self.manager)
        self.login("counter", "newpassword123", 401)
        self.assertEqual(len(self.request("GET", users, self.admin).json()), 1)

    def test_replacing_admin_and_disabling_stall(self):
        users = "/api/admin/owners"
        self.request("DELETE", users+"/3", self.second, 409)
        self.request("PUT", users+"/3", self.second, 409, json={"role":"owner"})
        self.request("POST", users, self.second,
                     json={"username":"replacement","password":self.password,"role":"stall_admin"})
        self.request("PUT", users+"/3", self.second, json={"role":"owner"})
        self.request("GET", "/api/admin/me", self.manager, 401)
        self.request("GET", users, self.login("south"), 403)
        manager = self.login("replacement")
        self.request("PUT", "/api/stalls/2", self.admin, json={"isActive":False})
        self.request("GET", users, manager, 403)
        self.login("replacement", status=401)
        self.request("GET", "/api/admin/me", self.owner)
        self.request("PUT", "/api/stalls/2", self.admin, json={"isActive":True})
        self.request("GET", users, self.login("replacement"))
        self.request("PUT", users+"/2", self.admin, json={"role":"stall_admin"})
        self.request("GET", users, self.login("north"))

    @patch.object(booking_service, "generate_marathi_pdf", return_value={})
    def test_staff_transfer_preserves_original_records(self, pdf):
        self.request("POST", "/api/bookings/", self.owner, json=dict(customerName="Example",
                     mobileNumber="0000000000",statueNumber="N1",totalAmount=50,advanceAmount=20))
        path = "/api/admin/owners/2"
        self.request("PUT", path, self.admin, 422, json={"stallId":2})
        self.request("PUT", path, self.admin, 409, json={"stallId":999, "password":"otherpass123"})
        self.request("PUT", path, self.admin, json={"stallId":2, "password":"otherpass123"})
        self.request("GET", "/api/admin/me", self.owner, 401)
        moved = self.login("north", "otherpass123")
        self.assertEqual(self.request("GET", "/api/admin/me", moved).json()["stallId"],2)
        self.assertEqual(self.request("GET", "/api/admin/stats", self.second).json()["total_received"],0)
        self.assertEqual(self.request("GET", "/api/admin/stats", self.admin).json()["total_received"],20)
        self.request("PUT", path, self.manager, 403, json={"stallId":1,"password":"otherpass456"})
