# 🌺 गणपती बाप्पा मूर्ती बुकिंग व व्यवस्थापन प्रणाली
### Ganpati Bappa Statue Booking & Multi-Stall SaaS Platform

A production-grade, enterprise-ready Web & Cloud platform designed specifically for Ganpati festival sculptors, statue artisans, and multi-stall booking centers. Built with **FastAPI**, **React 18 + Vite**, **PostgreSQL**, and powered by **Google Gemini 1.5 Flash AI**.

---

## Multi-stall administration

A platform admin creates stalls with a dedicated stall admin, manages admin appointments and transfers staff. Each stall admin manages their own team and settings. See the [stall and user management guide](ACCESS.md#manage-stalls-and-users).

## Production release

Follow [the release checklist](RELEASE.md) for schema revisions, data safety, PostgreSQL recovery, Compose, Android packaging and deployed service verification.

## Seasons, inventory and delivery

Open **Dashboard → मूर्ती साठा व वितरण** to manage statues, record handovers and review booking history. The [operations guide](OPERATIONS.md) covers season selection, upgrades, automatic backups and safe restoration.

## 📸 Application Screenshots & Visual Tour

### 1. 🔐 Admin & Stall Owner Login Portal
Secure authentication supporting Super Admin, Stall Owners, and counter staff with Marathi name recognition.
![Admin & Owner Login Portal](screenshots/01_login_portal.png)

---

### 2. 📝 Main Counter Booking Screen & Live Financial Calculator
Fast 3-step booking form with dynamic stall branding, 3 KPI metric cards, statue photo dropzone, and live balance amount calculator.
![Main Counter Booking Screen](screenshots/02_new_booking.png)

---

### 3. 📊 All Bookings Table & Co-Owner Performance Leaderboard
High-density data table with customer avatar badges, quick status filters, Cash vs. UPI ratio visualization, and partner collection rankings.
![All Bookings Table & Leaderboard](screenshots/All_Bookings.png)

---

### 4. 🤖 Gemini 1.5 Flash AI Business Copilot (AI ला विचारा)
Multilingual AI assistant (Marathi, Minglish, English), financial health score gauge (0–100), and automated WhatsApp debt recovery action plans.
![AI Business Copilot](screenshots/AI_Buisness_Analysis.png)

---

### 5. 📈 Revenue Analytics & Collection Breakdown
Comprehensive business analytics, payment mode distribution, and co-owner collection leaderboard.
![Business Analytics & Breakdown](screenshots/07_business_analytics.png)

---

### 6. 📋 Full Bookings Management & Audit
Edit booking details while preserving payment, refund and cancellation history.
![Full Bookings Management](screenshots/08_all_bookings_management.png)

---

### 7. ⚙️ Stall Branding, Receipt Address & Phone Settings
Customizable Devanagari receipt branding, official stall number, receipt contact numbers, and workshop address.
![Stall Settings & Branding](screenshots/09_stall_settings.png)

---

### 8. 🎪 Super Admin Multi-Stall Management (Multi-Tenant)
Centralized workspace to onboard, manage, and monitor multiple stalls and branches across the platform.
![Multi-Stall Management](screenshots/10_multi_stall_manager.png)

---

### 9. 👥 Co-Owner Accounts & Role Permissions
Add, edit, or deactivate stall co-owners, partners, and assign granular permissions per stall.
![Co-Owner Accounts & Permissions](screenshots/11_owner_management.png)

---

## 🌟 Key Features & Capabilities

### 🎪 1. Multi-Stall & Multi-Tenant SaaS Architecture
- **Super Admin Workspace:** Onboard unlimited artisan stalls, branches, and workshop centers with independent addresses, branding, and contact details.
- **Stall Admin & Co-Owner Management:** Assign unique staff and partners (उदा. *शिव, राहुल, हर्षद*) per stall.
- **Data Isolation:** Complete database separation ensures each stall only accesses its own reservations and collection metrics.

### 📝 2. High-Speed Counter Booking & Financial Settlement
- **3-Step Streamlined Form:** Customer information, statue details with camera photo dropzone, and live balance calculator.
- **Duplicate Statue Prevention:** Instant atomic validation prevents double-booking the same statue number.
- **Smart Payment Settlement:** Record each installment in paise, see the collector and payment method, and reconcile daily totals in IST.
- **Cancellation Protection:** Record full, partial or zero refunds and account separately for retained amounts. See the [payment and reconciliation guide](PAYMENTS.md).

### 📄 3. Dynamic Devanagari Vector PDF Receipts
- **Branded Festival Invoices:** Automatically renders each stall's Marathi name, stall number, workshop address, and phone numbers.
- **Visual Bill Preview:** Includes statue photograph, amount breakdown, payment mode checkboxes, and artisan stamp.
- **Direct WhatsApp Sharing:** 1-click share button to send customized PDF receipts directly to customer WhatsApp numbers.

### 🤖 4. Multilingual AI Copilot (AI ला विचारा)
- **Powered by Gemini 1.5 Flash:** Understands Marathi Devanagari, Minglish (*"aajche ekun sankalan kiti?"*), and English.
- **Financial Health Score Gauge:** Real-time collection efficiency score (0–100) with performance insights.
- **Automated Debt Recovery Action Plan:** Generates prioritized 3-day recovery strategies and customer reminder links.
- **Offline Math Fallback:** Local aggregation fallback ensures 100% uptime even if external AI quotas are exceeded.

### 🎨 5. Handcrafted Marathi UI/UX Design System
- **Artisan Color Palette:** Artisan Saffron (`#C84B19`), Deep Royal Plum (`#3B1845`), and Temple Gold (`#D4881A`).
- **Devanagari Typography:** Optimized with `Noto Sans Devanagari` and `Plus Jakarta Sans` for numeric amounts.
- **Pristine Layout:** Zero raw markdown asterisks, beautiful badges, interactive radio tiles, and high-density data tables.

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    subgraph Clients ["Client Layer (Responsive SPA)"]
        Desk["Billing Counter (Desktop / Tablet)"]
        Mobile["Mobile Web App (Artisans / Owners)"]
    end

    subgraph SecurityGateway ["Security & Reverse Proxy"]
        Nginx["Nginx / CloudFront CDN<br>HTTPS / SSL Termination"]
    end

    subgraph BackendApp ["FastAPI Backend Engine (Port 8000)"]
        API["FastAPI REST Routers (/api/*)"]
        Auth["JWT (HS256) + Bcrypt Auth Layer"]
        AI["Gemini 1.5 Flash AI Engine"]
        PDF["Headless Chromium Vector PDF Generator"]
    end

    subgraph StorageLayer ["Database & Cloud Assets"]
        PG[("PostgreSQL 16 Database<br>(or SQLite for local dev)")]
        S3[("AWS S3 / Static Storage<br>(Statue Photos & PDF Bills)")]
    end

    Desk --> SecurityGateway
    Mobile --> SecurityGateway
    SecurityGateway --> API
    API --> Auth
    API --> AI
    API --> PDF
    API --> PG
    PDF --> S3
```

---

## 🛠️ Tech Stack

| Component | Technologies Used |
|---|---|
| **Frontend SPA** | React 18, Vite 5, React Router v6, Axios, FontAwesome 6.5 |
| **Backend API** | Python 3.11, FastAPI, Uvicorn (ASGI), Pydantic v2 |
| **Database & ORM** | PostgreSQL 16 (Production) / SQLite, SQLAlchemy 2.0 |
| **Authentication** | OAuth2 Bearer, Stateless JWT (HS256), Passlib (Bcrypt) |
| **AI Intelligence** | Google Gemini 1.5 Flash API (`google-generativeai`) |
| **PDF Generation** | Headless Chromium & WeasyPrint with Devanagari Fonts |
| **Deployment & Cloud**| Docker, Docker Compose, AWS EC2, AWS S3, AWS CloudFront |

---

## 🚀 Quick Start Guide (Local Development)

### 1. Prerequisites
- Python 3.11+
- Node.js 18+ and npm
- PostgreSQL 16 (or local SQLite)

### 2. Clone Repository
```bash
git clone git@github.com:avdhut0011/ganpati-booking-web.git
cd ganpati-booking-web
```

### 3. Backend Setup
```bash
cd backend

# Create virtual environment (optional)
python -m venv venv
venv\Scripts\activate  # Windows (or source venv/bin/activate on Linux)

# Install dependencies
pip install -r requirements.txt

# Configure environment variables
cp .env.production.example .env
```

Edit `backend/.env`:
```ini
DATABASE_URL=postgresql://postgres:<your-password>@localhost:5432/ganpatidb
# Set independent random secrets as described below
PRODUCTION=false
JWT_SECRET=
SETUP_KEY=
GEMINI_API_KEY=your_gemini_api_key_here
CORS_ORIGINS=["http://localhost:5173", "http://localhost:3000"]
```

Start the backend server:
```bash
python run.py
# API is live at http://127.0.0.1:8000
```

### 4. Frontend Setup
```bash
cd ../frontend

# Install dependencies
npm install

# Start Vite dev server
npm run dev
# Frontend is live at http://localhost:5173
```

---

## Access and first setup

There are no default logins. Follow the [Phase 1 installation and upgrade guide](ACCESS.md) before starting the service. Existing installations need a password reset for any accounts still using the original demo passwords.

---

## AWS deployment

See the [deployment guide](AWS_DEPLOYMENT_GUIDE.md) for API routing, TLS, private file storage and verification. Check the actual resource costs in your AWS account.

---

## 🧪 Master Automated QA Test Suite

To run the complete automated test suite verifying all 7 modules:

```bash
python scripts/test_master_suite.py
```

### Verified Test Modules:
- [x] **Test 1:** Database & Multi-Stall Branding Isolation
- [x] **Test 2:** Multi-Language Owner Authentication (`admin`, `shiv`, `शिव`, `rahul`, `राहुल`)
- [x] **Test 3:** New Booking & Financial Calculation Engine
- [x] **Test 4:** Atomic Duplicate Statue Prevention
- [x] **Test 5:** Payment Settlement & Status Transitions
- [x] **Test 6:** AI Business Intelligence & Health Scoring
- [x] **Test 7:** Multilingual AI Chatbot (Marathi, English, Minglish)

---

## 👨‍💻 Developer & Support

- **Lead Developer:** Avadhut Jagtap
- **Contact:** 📞 8390397800 | ✉️ avadhutjagtap1341@gmail.com
- **Repository:** [https://github.com/avdhut0011/ganpati-booking-web](https://github.com/avdhut0011/ganpati-booking-web)

*॥ गणपती बाप्पा मोरया, मंगलमूर्ती मोरया ॥* 🌺
