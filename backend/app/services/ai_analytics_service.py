from app.services import ledger
import os
import json
import urllib.request
import urllib.error
from datetime import datetime
from app.database import stall_rows
from sqlalchemy.orm import Session
from app.models.booking import Booking
from app.models.stall import Stall
from app.models.admin import AdminUser
from app.config import settings

def get_gemini_api_key() -> str:
    """Retrieve Gemini API key from settings or environment."""
    return os.environ.get("GEMINI_API_KEY", settings.GEMINI_API_KEY or "").strip()

def call_gemini_api(prompt: str, api_key: str = None) -> str | None:
    """Call Google Gemini API with the provided prompt."""
    key = api_key or get_gemini_api_key()
    if not key or len(key) < 10:
        return None

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key={key}"
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt}
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "maxOutputTokens": 1024,
        }
    }

    try:
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=3) as response:
            res_data = json.loads(response.read().decode("utf-8"))
            candidates = res_data.get("candidates", [])
            if candidates:
                parts = candidates[0].get("content", {}).get("parts", [])
                if parts:
                    return parts[0].get("text", "").strip()
    except Exception:
        pass

    return None

def get_stall_metrics_snapshot(db: Session) -> dict:
    """Gather live data metrics for AI analysis."""
    stall = db.get(Stall, db.info["stall_id"])
    stall_name = stall.stall_name if stall else "सदिच्छा कला केंद्र"
    stall_number = stall.stall_number if stall else "स्टॉल क्र.१०"

    all_bookings = stall_rows(db, Booking).all()
    stats = ledger.summarize(all_bookings)
    active_bookings = [b for b in all_bookings if b.booking_status != "CANCELLED"]
    business = stats["total_business_value"]
    rate = stats["active_received"] / business * 100 if business else 0
    day = stats["daily"]

    # Top 5 pending customers
    pending_customers = sorted(
        [b for b in active_bookings if float(b.balance_amount or 0) > 0],
        key=lambda x: float(x.balance_amount or 0),
        reverse=True
    )[:5]

    top_pending = [
        {
            "bookingId": b.booking_id,
            "customerName": b.customer_name,
            "mobileNumber": b.mobile_number,
            "statueNumber": b.statue_number,
            "balanceAmount": float(b.balance_amount or 0),
            "totalAmount": float(b.total_amount or 0),
            "bookingDate": b.booking_date,
            "bookedByOwner": b.booked_by_owner
        }
        for b in pending_customers
    ]

    return {
        "stallName": stall_name,
        "stallNumber": stall_number,
        "totalBookings": stats["total_bookings"], "bookedCount": stats["booked_count"],
        "paidCount": stats["paid_count"], "cancelledCount": stats["cancelled_count"],
        "totalBusinessValue": business, "activeReceived": stats["active_received"],
        "totalReceived": stats["total_received"], "totalCash": stats["total_cash_received"],
        "totalUpi": stats["total_upi_received"], "totalBank": stats["total_bank_received"],
        "opening": stats["opening"], "refunds": stats["refunds"], "retained": stats["retained"],
        "totalPending": stats["total_pending_balance"],
        "collectionRate": round(rate, 1), "ownerStats": stats["owner_stats"],
        "topPending": top_pending, "todayBookings": stats["today_count"],
        "todayCash": day["cash"], "todayUpi": day["upi"], "todayBank": day["bank"],
        "todayTotal": day["total"], "todayOwners": day["owners"],
        "todayGross": day["gross"], "todayRefunds": day["refunds"]
    }


def generate_ai_business_insights(db: Session, language: str = "mr") -> dict:
    """Generate comprehensive AI business insights with Gemini or Statistical Fallback."""
    metrics = get_stall_metrics_snapshot(db)
    api_key = get_gemini_api_key()

    # Calculate Health Score (0 to 100)
    cr = metrics["collectionRate"]
    if cr >= 80:
        health_label = "उत्कृष्ट 🚀 (कलेक्शन गती मजबूत)"
        health_color = "var(--success)"
        health_score = 92
    elif cr >= 60:
        health_label = "चांगले 👍 (सामान्य वसुली)"
        health_color = "var(--primary)"
        health_score = 75
    elif cr >= 40:
        health_label = "मध्यम ⚡ (बाकी वसुली वाढवा)"
        health_color = "var(--accent)"
        health_score = 55
    else:
        health_label = "लक्ष द्या ⚠️ (कमी ॲडव्हान्स)"
        health_color = "var(--danger)"
        health_score = 35

    ai_generated_summary = None
    ai_generated_highlights = None
    is_gemini = False

    if api_key:
        prompt = f"""
तुम्ही '{metrics["stallName"]}' या गणपती मूर्ती स्टॉलचे AI व्यावसायिक सल्लागार (AI Business Advisor) आहात.
खालील स्टॉल डेटाचा वापर करून मालकांना समजेल अशा शुद्ध व प्रेरणादायी मराठी भाषेत अंतर्दृष्टी (Business Insights) द्या.

[स्टॉल डेटा]:
- एकूण व्यवसाय: ₹{metrics["totalBusinessValue"]:,.2f}
- एकूण जमा: ₹{metrics["totalReceived"]:,.2f} (रोख: ₹{metrics["totalCash"]:,.2f}, UPI: ₹{metrics["totalUpi"]:,.2f})
- शिल्लक बाकी रक्कम: ₹{metrics["totalPending"]:,.2f}
- बुकिंग स्थिती: एकूण {metrics["totalBookings"]} (पूर्ण जमा: {metrics["paidCount"]}, चालू: {metrics["bookedCount"]}, रद्द: {metrics["cancelledCount"]})
- Bank: {metrics["totalBank"]}, जुनी जमा: {metrics["opening"]}, परतावा: {metrics["refunds"]}, रद्द बुकिंगवर ठेवलेली रक्कम: {metrics["retained"]}
- चालू व्यवसायाचा कलेक्शन दर: {metrics["collectionRate"]}%
- मालक कामगिरी: {metrics["ownerStats"]}
- आजचे संकलन: ₹{metrics["todayTotal"]:,.2f} (बुकिंग्ज: {metrics["todayBookings"]})

कृपया खालील JSON फॉरमॅटमध्येच उत्तर द्या, इतर कोणताही मजकूर लिहू नका:
{{
  "executiveSummary": "थोडक्यात २ वाक्यांत व्यवसायाचा आढावा आणि मार्गदर्शन (मराठीत)",
  "highlights": [
    "ठळक विश्लेषण १ (कलेक्शन व पेमेंट ट्रेंड)",
    "ठळक विश्लेषण २ (बाकी रक्कम वसुली सूचना)",
    "ठळक विश्लेषण ३ (मालक कामगिरी किंवा इन्व्हेंटरी सल्ला)"
  ],
  "recommendations": [
    "सल्ला १",
    "सल्ला २"
  ]
}}
"""
        if language == "en":
            prompt = "You are a business advisor. Respond only in English. Use the provided metrics accurately. " +                 "Return JSON with executiveSummary (string), highlights (list of strings), and recommendations (list of strings). Data: " + json.dumps(metrics, ensure_ascii=False)
        raw_res = call_gemini_api(prompt, api_key)
        if raw_res:
            try:
                clean_json = raw_res.replace("```json", "").replace("```", "").strip()
                parsed = json.loads(clean_json)
                ai_generated_summary = parsed.get("executiveSummary")
                ai_generated_highlights = parsed.get("highlights")
                is_gemini = bool(ai_generated_summary and ai_generated_highlights)
            except Exception as e:
                print(f"[JSON Parse Error from Gemini] {e}")

    # Fallback to Statistical Template if Gemini was unavailable or errored
    if not is_gemini:
        ai_generated_summary = (
            f"{metrics['stallName']} मध्ये सध्या एकूण ₹{metrics['totalBusinessValue']:,.2f} चा व्यवसाय नोंदवला गेला असून "
            f"₹{metrics['activeReceived']:,.2f} ({metrics['collectionRate']}%) रक्कम यशस्वीरीत्या संकलित झाली आहे. "
            f"उर्वरित ₹{metrics['totalPending']:,.2f} बाकी वसुलीसाठी नियोजन आवश्यक आहे."
        )
        ai_generated_highlights = [
            f"💳 निव्वळ जमा: रोख ₹{metrics['totalCash']:,.2f}, UPI ₹{metrics['totalUpi']:,.2f}, बँक ₹{metrics['totalBank']:,.2f}, जुनी जमा ₹{metrics['opening']:,.2f}.",
            f"⏳ बाकी रक्कम: एकूण ₹{metrics['totalPending']:,.2f} येणे बाकी आहे. टॉप {len(metrics['topPending'])} ग्राहकांकडे मोठी रक्कम थकीत आहे.",
            f"👥 बुकिंग्स: एकूण {metrics['totalBookings']} मूर्तींपैकी {metrics['paidCount']} पूर्ण जमा व {metrics['bookedCount']} अद्याप चालू आहेत."
        ]

    if language == "en":
        health_label = ("Excellent · strong collections" if cr >= 80 else
                        "Good · normal collections" if cr >= 60 else
                        "Moderate · improve collections" if cr >= 40 else "Attention · low advances")
        if not is_gemini or not ai_generated_summary:
            ai_generated_summary = (
                f"{metrics['stallName']} recorded business worth ₹{metrics['totalBusinessValue']:,.2f}. "
                f"₹{metrics['activeReceived']:,.2f} ({metrics['collectionRate']}%) has been collected from active bookings. "
                f"Plan collection of the remaining ₹{metrics['totalPending']:,.2f}."
            )
            ai_generated_highlights = [
                f"Net receipts: Cash ₹{metrics['totalCash']:,.2f}, UPI ₹{metrics['totalUpi']:,.2f}, Bank ₹{metrics['totalBank']:,.2f}, opening balance ₹{metrics['opening']:,.2f}.",
                f"Outstanding: ₹{metrics['totalPending']:,.2f}, including outstanding balances for the top {len(metrics['topPending'])} customers.",
                f"Bookings: {metrics['totalBookings']} total, {metrics['paidCount']} fully paid, {metrics['bookedCount']} open."
            ]

    # Pre-formatted daily report
    daily_report_whatsapp = (
        f"🌺 *{metrics['stallName']} - दैनिक व्यवसाय अहवाल* 🌺\n"
        f"📅 {ledger.today().strftime('%d/%m/%Y')} IST • नवीन बुकिंग्ज {metrics['todayBookings']}\n"
        f"जमा ₹{metrics['todayGross']:,.2f} − परतावे ₹{metrics['todayRefunds']:,.2f}\n"
        f"निव्वळ जमा *₹{metrics['todayTotal']:,.2f}*\n"
        f"रोख ₹{metrics['todayCash']:,.2f} • UPI ₹{metrics['todayUpi']:,.2f} • बँक ₹{metrics['todayBank']:,.2f}\n"
        f"सर्व सक्रिय बुकिंग्जची बाकी ₹{metrics['totalPending']:,.2f}\n\n"
        f"👥 *आजचे मालकनिहाय संकलन*\n"
    )
    if language == "en":
        daily_report_whatsapp = (
            f"🌺 *{metrics['stallName']} - Daily business report* 🌺\n"
            f"📅 {ledger.today().strftime('%d/%m/%Y')} IST • New bookings {metrics['todayBookings']}\n"
            f"Received ₹{metrics['todayGross']:,.2f} − refunds ₹{metrics['todayRefunds']:,.2f}\n"
            f"Net received *₹{metrics['todayTotal']:,.2f}*\n"
            f"Cash ₹{metrics['todayCash']:,.2f} • UPI ₹{metrics['todayUpi']:,.2f} • Bank ₹{metrics['todayBank']:,.2f}\n"
            f"Outstanding on all active bookings ₹{metrics['totalPending']:,.2f}\n\n"
            f"👥 *Today's employee collections*\n"
        )
    for o in metrics["todayOwners"]:
        daily_report_whatsapp += f"• *{o['name']}* ₹{o['total']:,.2f}\n"
    daily_report_whatsapp += "\n🚩 *Ganpati Bappa Morya* 🚩" if language == "en" else "\n🚩 *॥ गणपती बाप्पा मोरया ॥* 🚩"

    return {
        "success": True,
        "isAiPowered": is_gemini,
        "healthScore": health_score,
        "healthLabel": health_label,
        "healthColor": health_color,
        "metrics": metrics,
        "executiveSummary": ai_generated_summary,
        "highlights": ai_generated_highlights,
        "dailyReportWhatsapp": daily_report_whatsapp,
        "topPending": metrics["topPending"]
    }

def ask_ai_query(db: Session, query: str, language: str = "mr") -> dict:
    """Answer natural language queries from owners in Marathi, English, and Minglish (Roman Marathi)."""
    metrics = get_stall_metrics_snapshot(db)
    api_key = get_gemini_api_key()
    q_clean = (query or "").strip()

    if not q_clean:
        return {"success": False, "message": "Enter a question." if language == "en" else "कृपया प्रश्न टाका."}

    today_str = ledger.today().strftime("%d/%m/%Y")

    # If Gemini API key is available, call Gemini with structured multilingual prompt
    if api_key:
        prompt = f"""
तुम्ही '{metrics["stallName"]}' ({metrics["stallNumber"]}) या गणपती मूर्ती स्टॉलचे AI बिझनेस मॅनेजर (AI Business Assistant) आहात.
मालकाने (Owner) विचारलेल्या प्रश्नाचे खालील स्टॉल डेटाच्या आधारे १००% अचूक, मुद्देसूद आणि आदराने मराठीत (Devanagari) उत्तर द्या.

[भाषा नियम (IMPORTANT)]:
1. वापरकर्त्याने मराठी (उदा. 'आजचे एकूण संकलन किती?'), इंग्रजी (उदा. 'What is today's total collection?'), किंवा मिंग्लिश / रोमन मराठी (उदा. 'aajche ekun sankalan kiti?', 'sarvat jast baki konakade ahe?', 'shiv ne kiti booking kelya?') यापैकी कोणत्याही भाषेत प्रश्न विचारला तरी त्याचा अर्थ समजून घ्या.
2. उत्तर नेहमी शुद्ध, स्पष्ट, नम्र व वाचायला सोप्या अशा **मराठी देवनागरी लिपीतच** द्या.
3. पैशांची आकडेमोड स्पष्टपणे **₹ (रुपये)** चिन्हासह ठळक अक्षरात (bold) लिहा.

[स्टॉल लाइव्ह डेटा ({today_str})]:
- एकूण व्यवसाय मूल्य (Total Business Value): ₹{metrics["totalBusinessValue"]:,.2f}
- एकूण जमा रक्कम (Total Received): ₹{metrics["totalReceived"]:,.2f} (active collection rate {metrics["collectionRate"]}%)
  • रोख संकलन (Cash): ₹{metrics["totalCash"]:,.2f}
  • UPI संकलन (Online): ₹{metrics["totalUpi"]:,.2f}
- शिल्लक बाकी रक्कम (Total Pending): ₹{metrics["totalPending"]:,.2f}
- एकूण बुकिंग्ज संख्या: {metrics["totalBookings"]} (पूर्ण जमा: {metrics["paidCount"]}, चालू बाकी: {metrics["bookedCount"]}, रद्द: {metrics["cancelledCount"]})
- Bank: {metrics["totalBank"]}, opening: {metrics["opening"]}, refunds: {metrics["refunds"]}, retained: {metrics["retained"]}
- आजचे संकलन ({today_str}), Bank: {metrics["todayBank"]}:
  • आजचे बुकिंग्ज: {metrics["todayBookings"]}
  • आजची रोख (Cash): ₹{metrics["todayCash"]:,.2f}
  • आजचे UPI: ₹{metrics["todayUpi"]:,.2f}
  • आजचे एकूण संकलन: ₹{metrics["todayTotal"]:,.2f}
- सह-मालक कामगिरी (Owner Performance):
{json.dumps(metrics["ownerStats"], ensure_ascii=False, indent=2)}
- टॉप बाकीदार ग्राहक (Top Pending Debtors):
{json.dumps(metrics["topPending"], ensure_ascii=False, indent=2)}

[मालकाचा प्रश्न]:
"{q_clean}"

कृपया वरील डेटाच्या आधारे अचूक, संक्षिप्त आणि परिपूर्ण मराठीत उत्तर द्या:
"""
        if language == "en":
            prompt = (
                "Answer the question in clear English using only the provided stall data. "
                "Use rupees and concise formatting. Data: " + json.dumps(metrics, ensure_ascii=False)
                + "\nQuestion: " + q_clean
            )
        ai_response = call_gemini_api(prompt, api_key)
        if ai_response:
            return {
                "success": True,
                "query": q_clean,
                "answer": ai_response,
                "source": "gemini"
            }

    # =========================================================================
    # ADVANCED MULTILINGUAL HEURISTIC & SEMANTIC OFFLINE ENGINE (Marathi, English & Minglish)
    # =========================================================================
    import re
    q_norm = q_clean.lower()
    q_spaced = " " + q_norm + " "

    def has_any(keyword_list):
        for kw in keyword_list:
            kw_l = kw.lower()
            # If short ascii word (<=3 letters like 'hi'), strictly match whole word
            if len(kw_l) <= 3 and kw_l.isascii():
                if re.search(r'\b' + re.escape(kw_l) + r'\b', q_spaced):
                    return True
            else:
                if kw in q_clean or kw_l in q_norm or kw_l in q_spaced:
                    return True
                if re.search(r'\b' + re.escape(kw_l) + r'\b', q_spaced):
                    return True
        return False

    # 1. GREETINGS & SMALL TALK (Only if short query or explicit greeting phrase)
    greeting_words = ["hi", "hello", "hey", "namaskar", "namaste", "ram ram", "pranam", "bappa", "morya", "ganpati", "नमस्कार", "राम राम", "प्रणाम", "मोरया", "गणपती"]
    if has_any(greeting_words) and (len(q_norm.split()) <= 3 or not has_any(["sankalan", "jama", "baki", "pending", "owner", "cash", "upi", "booking", "व्यवसाय", "रक्कम", "किती", "kiti", "plan", "strategy"])):
        answer = (
            (f"🚩 **Ganpati Bappa Morya** 🚩\n\nHello! I am the AI assistant for **{metrics['stallName']}**.\nAsk about today's collections, outstanding balances, payment methods, recovery plans or team performance." if language == "en" else (f"🚩 **॥ गणपती बाप्पा मोरया ॥** 🚩\n\n"
            f"नमस्कार! मी **{metrics['stallName']}** चा AI सहाय्यक आहे.\n"
            f"तुम्ही मला आजचे संकलन, शिल्लक बाकी, रोख/UPI तपशील, वसुली नियोजन किंवा मालकांची कामगिरी विचारू शकता.\n"
            f"💡 *उदा. 'aajche sankalan kiti?', 'पुढील ३ दिवसांची बाकी वसुली रणनीती काय असावी?', 'रोख आणि UPI चे प्रमाण काय आहे?'*"))
        )

    # 2. ACTIONABLE RECOVERY STRATEGY & PLANNING (बाकी वसुली रणनीती व नियोजन)
    elif (has_any(["planning", "strategy", "रणनीती", "नियोजन", "plan", "कशी करावी", "कसे करावे", "recovery", "vasuli", "action plan", "३ दिवस", "3 days", "मार्गदर्शन", "सल्ला"])
          and has_any(["baki", "pending", "thakit", "balance", "रक्कम", "वसूल", "वसुली", "amount", "collect", "collection"])):
        top_list = metrics.get("topPending", [])
        top_debtor_names = ", ".join([f"{c['customerName']} (₹{c['balanceAmount']:,.2f})" for c in top_list[:3]]) if top_list else ("all customers" if language == "en" else "सर्व ग्राहक")
        
        answer = (
            (f"🎯 **Three-day collection plan**\n\nOutstanding: **₹{metrics['totalPending']:,.2f}** across {metrics['bookedCount']} bookings.\n\n**Day 1:** Send reminders to customers with the largest balances ({top_debtor_names}).\n**Day 2:** Ask the responsible employees to follow up by phone and request UPI payment.\n**Day 3:** Prepare receipts, QR codes and cash records before pickup. Hand over idols after full payment." if language == "en" else (f"🎯 **पुढील ३ दिवसांची स्मार्ट बाकी वसुली रणनीती (Action Plan):**\n\n"
            f"📊 **सद्यस्थिती:** एकूण **₹{metrics['totalPending']:,.2f}** येणे बाकी असून **{metrics['bookedCount']}** ग्राहकांकडे रक्कम थकीत आहे.\n\n"
            f"📌 **१. दिवस १ (डिजिटल आठवण):**\n"
            f"• सर्वाधिक बाकी असणाऱ्या टॉप ग्राहकांना ({top_debtor_names}) डॅशबोर्डवरील **'आठवण पाठवा'** बटणाने त्वरित WhatsApp पेमेंट आठवण मेसेज पाठवा.\n\n"
            f"📌 **२. दिवस २ (मालक वैयक्तिक फॉलो-अप):**\n"
            f"• ज्या सह-मालकाने बुकिंग घेतले आहे त्यांनी ग्राहकांशी थेट फोनवरून बोलून रक्कम UPI द्वारे आधीच भरण्याची विनंती करावी.\n\n"
            f"📌 **३. दिवस ३ (मूर्ती नेण्याच्या वेळेस वसुली):**\n"
            f"• स्टॉलवर मूर्ती नेण्यासाठी ग्राहक येण्यापूर्वी बिल तयार ठेवा. काऊंटरवर **UPI QR कोड स्टँड** व कॅश हिशोब तयार ठेवून पूर्ण रक्कम (100%) जमा झाल्यानंतरच मूर्ती रवाना करावी.\n\n"
            f"💡 *अंदाज: या नियोजनामुळे पुढील ३ दिवसांत किमान ७०% ते ८०% बाकी रक्कम सहज वसूल होईल!*"))
        )

    # 3. CASH VS UPI RATIO & COMPARISON (रोख आणि UPI चे प्रमाण / टक्केवारी)
    elif (has_any(["प्रमाण", "ratio", "percentage", "टक्केवारी", "तुलना", "compare", "split", "praman", "दोन्ही", "both"])
          or (has_any(["rokh", "cash", "कॅश", "रोख"]) and has_any(["upi", "online", "ऑनलाईन", "ऑनलाइन"]))):
        tot = metrics['totalReceived']
        cash_pct = round((metrics['totalCash'] / tot * 100), 1) if tot > 0 else 0
        upi_pct = round((metrics['totalUpi'] / tot * 100), 1) if tot > 0 else 0
        
        answer = (
            (f"💳 **Cash and UPI payment split**\n• Cash: **₹{metrics['totalCash']:,.2f}** ({cash_pct}%)\n• UPI: **₹{metrics['totalUpi']:,.2f}** ({upi_pct}%)\n• Total: **₹{tot:,.2f}**\nBank ₹{metrics['totalBank']:,.2f} • Opening balance ₹{metrics['opening']:,.2f}" if language == "en" else (f"💳 **रोख (Cash) आणि UPI पेमेंट प्रमाण:**\n\n"
            f"• 💵 **रोख (Cash):** **₹{metrics['totalCash']:,.2f}** ({cash_pct}%)\n"
            f"• 📱 **UPI:** **₹{metrics['totalUpi']:,.2f}** ({upi_pct}%)\n"
            f"• 📊 **एकूण संकलित रक्कम:** **₹{tot:,.2f}** (100%)\n\n"
            f"बँक ₹{metrics['totalBank']:,.2f} • जुनी जमा ₹{metrics['opening']:,.2f}"))
        )

    # 4. TOP PENDING CUSTOMERS / WHO OWES MOST / HIGHEST PENDING AMOUNT
    elif (has_any(["sarvat jast", "sarvat mothi", "highest", "top", "maximum", "सर्वात जास्त", "सर्वाधिक", "konakade", "konache", "who", "कोणाकडे", "कोणाची", "top pending", "baki list", "pending list", "debtor", "debtors", "यादी", "list", "dakhva", "sang", "give me highest"])
          and has_any(["baki", "pending", "thakit", "balance", "बाकी", "थकीत", "रक्कम", "dues", "dene", "amount"])):
        top_list = metrics.get("topPending", [])
        if not top_list:
            answer = ("No customer has a large outstanding balance." if language == "en" else ("🎉 **सध्या कोणत्याही ग्राहकाकडे मोठी बाकी रक्कम शिल्लक नाही!** सर्व पेमेंट पूर्ण झाले आहे."))
        else:
            first_c = top_list[0]
            lines = [
                f"⚠️ **सर्वात जास्त बाकी असणारे टॉप {len(top_list)} ग्राहक:**\n",
                f"🥇 **सर्वाधिक बाकी:** 👤 **{first_c['customerName']}** यांच्याकडे **₹{first_c['balanceAmount']:,.2f}** बाकी शिल्लक आहे (मूर्ती क्र. **{first_c['statueNumber']}** | 📞 `{first_c['mobileNumber']}`).\n",
                f"📋 **संपूर्ण टॉप बाकी यादी:**"
            ]
            for idx, c in enumerate(top_list, 1):
                lines.append(
                    f"{idx}. 👤 **{c['customerName']}** (मूर्ती: **{c['statueNumber']}**)\n"
                    f"   • बाकी: **₹{c['balanceAmount']:,.2f}** (एकूण: ₹{c['totalAmount']:,.2f})\n"
                    f"   • फोन: 📞 `{c['mobileNumber']}` | बुकिंग: {c.get('bookedByOwner', '-')}"
                )
            lines.append(f"\n💡 एकूण शिल्लक बाकी: **₹{metrics['totalPending']:,.2f}** आहे ({metrics['bookedCount']} चालू बुकिंग्ज).")
            if language == "en":
                lines = [f"⚠️ **Top {len(top_list)} outstanding customers:**"]
                for idx, c in enumerate(top_list, 1):
                    lines.append(
                        f"{idx}. **{c['customerName']}** (idol {c['statueNumber']}) · "
                        f"Outstanding **₹{c['balanceAmount']:,.2f}** · Total ₹{c['totalAmount']:,.2f} · "
                        f"Phone {c['mobileNumber']} · Booked by {c.get('bookedByOwner', '-')}"
                    )
                lines.append(f"Total outstanding: **₹{metrics['totalPending']:,.2f}** ({metrics['bookedCount']} open bookings).")
            answer = "\n".join(lines)

    # 5. SPECIFIC OWNER PERFORMANCE (Dynamic Owner Lookup)
    elif any(
        (o["name"].lower() in q_spaced or
         (o["name"] == "शिव" and has_any(["shiv", "shiva", "shivane", "shivne", "shivche", "shivcha", "शिव", "शिवने", "शिवचे"])) or
         (o["name"] == "राहुल" and has_any(["rahul", "rahula", "rahulne", "rahulche", "rahulcha", "राहुल", "राहुलने", "राहुलचे"])) or
         (o["name"] == "हर्षद" and has_any(["harshad", "harshada", "harshadne", "harshadche", "हर्षद", "हर्षदने", "हर्षदचे"])) or
         (o["name"] == "अनिकेत" and has_any(["aniket", "aniketne", "aniketche", "अनिकेत"])) or
         (o["name"].lower() in q_norm)
        )
        for o in metrics.get("ownerStats", [])
    ):
        matched_owner = None
        for o in metrics.get("ownerStats", []):
            o_name = o["name"].lower()
            if (o_name in q_spaced or
                (o["name"] == "शिव" and has_any(["shiv", "shiva", "shivane", "shivne", "shivche", "shivcha", "शिव", "शिवने", "शिवचे"])) or
                (o["name"] == "राहुल" and has_any(["rahul", "rahula", "rahulne", "rahulche", "rahulcha", "राहुल", "राहुलने", "राहुलचे"])) or
                (o["name"] == "हर्षद" and has_any(["harshad", "harshada", "harshadne", "harshadche", "हर्षद", "हर्षदने", "हर्षदचे"])) or
                (o["name"] == "अनिकेत" and has_any(["aniket", "aniketne", "aniketche", "अनिकेत"])) or
                (o_name in q_norm)):
                matched_owner = o
                break

        if matched_owner:
            answer = (
                (f"👤 **{matched_owner['name']} performance:**\n• Bookings: **{matched_owner['count']}**\n• Net received: **₹{matched_owner['total']:,.2f}**\n• Cash: ₹{matched_owner['cash']:,.2f} • UPI: ₹{matched_owner['upi']:,.2f} • Bank: ₹{matched_owner['bank']:,.2f}" if language == "en" else (f"👤 **{matched_owner['name']} यांची कामगिरी:**\n"
                f"• एकूण बुकिंग्ज: **{matched_owner['count']}**\n"
                f"• एकूण जमा रक्कम: **₹{matched_owner['total']:,.2f}**\n"
                f"  - 💵 रोख (Cash): **₹{matched_owner['cash']:,.2f}**\n"
                f"  - 📱 UPI: **₹{matched_owner['upi']:,.2f}** • Bank ₹{matched_owner['bank']:,.2f}"))
            )
        else:
            answer = ("Employee information unavailable." if language == "en" else ("संबंधित मालकाची माहिती उपलब्ध नाही."))

    # 6. TODAY'S COLLECTION & PERFORMANCE
    elif has_any(["aaj", "aajche", "aajch", "aajacha", "aajcha", "today", "todays", "today's", "आज", "आजचे", "आजचा", "आजचं"]):
        answer = (
            (f"📅 **Today's business report ({today_str}):**\n• New bookings: **{metrics['todayBookings']}**\n• Net receipts: **₹{metrics['todayTotal']:,.2f}**\n• Cash: ₹{metrics['todayCash']:,.2f} • UPI: ₹{metrics['todayUpi']:,.2f} • Bank: ₹{metrics['todayBank']:,.2f}" if language == "en" else (f"📅 **आजचा व्यवसाय अहवाल ({today_str}):**\n"
            f"• आजची नवीन बुकिंग्ज: **{metrics['todayBookings']}**\n"
            f"• आजचे एकूण संकलन: **₹{metrics['todayTotal']:,.2f}**\n"
            f"  - 💵 रोख (Cash): **₹{metrics['todayCash']:,.2f}**\n"
            f"  - 📱 UPI: **₹{metrics['todayUpi']:,.2f}** • Bank ₹{metrics['todayBank']:,.2f}"))
        )

    # 7. PAYMENT MODE - CASH ONLY
    elif has_any(["rokh", "cash", "kash", "rok", "कॅश", "रोख", "नगद"]):
        answer = (
            (f"💵 **Cash receipts:**\n• Total: **₹{metrics['totalCash']:,.2f}**\n• Today: **₹{metrics['todayCash']:,.2f}**" if language == "en" else (f"💵 **रोख (Cash) संकलन तपशील:**\n"
            f"• स्टॉलवर आतापर्यंत एकूण **₹{metrics['totalCash']:,.2f}** रोख जमा झाले आहे.\n"
            f"• आजचे रोख संकलन: **₹{metrics['todayCash']:,.2f}** आहे."))
        )

    # 8. PAYMENT MODE - UPI / ONLINE ONLY
    elif has_any(["upi", "online", "digital", "gpay", "phonepe", "scanner", "ऑनलाईन", "यूपीआय", "ऑनलाइन"]):
        answer = (
            (f"📱 **UPI receipts:**\n• Total: **₹{metrics['totalUpi']:,.2f}**\n• Today: **₹{metrics['todayUpi']:,.2f}**" if language == "en" else (f"📱 **UPI संकलन तपशील:**\n"
            f"• स्टॉलवर आतापर्यंत एकूण **₹{metrics['totalUpi']:,.2f}** UPI द्वारे जमा झाले आहे.\n"
            f"• आजचे UPI संकलन: **₹{metrics['todayUpi']:,.2f}** आहे."))
        )

    # 9. PENDING DUES & BALANCE
    elif has_any(["baki", "pending", "balance", "thakit", "yeils", "dene", "shillak", "remaining", "बाकी", "थकीत", "शिल्लक"]):
        answer = (
            (f"⏳ **Outstanding balances:**\n• Total outstanding: **₹{metrics['totalPending']:,.2f}**\n• Open bookings: **{metrics['bookedCount']}**\n• Collection rate: **{metrics['collectionRate']}%**" if language == "en" else (f"⏳ **शिल्लक बाकी रक्कम तपशील:**\n"
            f"• एकूण बाकी रक्कम: **₹{metrics['totalPending']:,.2f}**\n"
            f"• चालू बाकी असणाऱ्या मूर्ती: **{metrics['bookedCount']}**\n"
            f"• एकूण कलेक्शन दर: **{metrics['collectionRate']}%** पूर्ण झाले आहे."))
        )

    # 8. STATUE COUNT / INVENTORY / BOOKING STATUS BREAKDOWN
    elif has_any(["murti", "statue", "statues", "idols", "booking", "bookings", "संख्या", "मूर्ती", "स्टॅच्यू", "kiti"]):
        answer = (
            (f"📋 **Booking status:**\n• Total: **{metrics['totalBookings']}**\n• Fully paid: **{metrics['paidCount']}**\n• Booked: **{metrics['bookedCount']}**\n• Cancelled: **{metrics['cancelledCount']}**" if language == "en" else (f"📋 **मूर्ती बुकिंग स्थिती तपशील:**\n"
            f"• एकूण नोंदणीकृत बुकिंग्ज: **{metrics['totalBookings']}**\n"
            f"  - 🟢 पूर्ण रक्कम जमा (PAID): **{metrics['paidCount']}**\n"
            f"  - 🟠 चालू बुकिंग (BOOKED/बाकी): **{metrics['bookedCount']}**\n"
            f"  - 🔴 रद्द बुकिंग्ज (CANCELLED): **{metrics['cancelledCount']}**"))
        )

    # 9. CANCELLED BOOKINGS
    elif has_any(["radd", "cancel", "cancelled", "rad", "रद्द", "कॅन्सल"]):
        answer = (f"🔴 **{metrics['cancelledCount']}** bookings have been cancelled." if language == "en" else (f"🔴 आतापर्यंत एकूण **{metrics['cancelledCount']}** बुकिंग्ज रद्द (Cancelled) करण्यात आल्या आहेत."))

    # 10. PAID / COMPLETED BOOKINGS
    elif has_any(["purna", "paid", "clear", "settled", "पूर्ण", "पेड"]):
        answer = (f"🟢 **{metrics['paidCount']}** bookings are fully paid." if language == "en" else (f"🟢 आतापर्यंत एकूण **{metrics['paidCount']}** ग्राहकांचे पूर्ण पेमेंट (PAID) जमा झाले आहे."))

    # 11. ALL OWNERS BREAKDOWN / COMPARISON
    elif has_any(["malak", "owner", "owners", "kamgiri", "perform", "sarv malak", "मालक", "कामगिरी", "सगळे"]):
        lines = ["👥 **सर्व सह-मालक संकलन तपशील:**\n"]
        for o in metrics.get("ownerStats", []):
            lines.append(f"• **{o['name']}**: {o['count']} बुकिंग्ज | एकूण जमा: **₹{o['total']:,.2f}** (रोख: ₹{o['cash']:,.2f}, UPI: ₹{o['upi']:,.2f})")
        if language == "en":
            lines = ["👥 **Team collections:**"]
            for o in metrics.get("ownerStats", []):
                lines.append(f"• **{o['name']}**: {o['count']} bookings · Net ₹{o['total']:,.2f} (cash ₹{o['cash']:,.2f}, UPI ₹{o['upi']:,.2f})")
        answer = "\n".join(lines)

    # 12. TOTAL BUSINESS VALUE / OVERALL TURNOVER
    elif has_any(["ekun", "total", "turnover", "vyavsay", "turn over", "business", "sarv", "sagla", "एकूण", "व्यवसाय", "टर्नओव्हर"]):
        answer = (
            (f"📊 **{metrics['stallName']} business summary:**\n• Booking value: **₹{metrics['totalBusinessValue']:,.2f}**\n• Net receipts: **₹{metrics['totalReceived']:,.2f}** (collection rate {metrics['collectionRate']}%)\n• Cash: ₹{metrics['totalCash']:,.2f} • UPI: ₹{metrics['totalUpi']:,.2f}\n• Outstanding: **₹{metrics['totalPending']:,.2f}**\n• Bookings: {metrics['totalBookings']} (paid {metrics['paidCount']}, open {metrics['bookedCount']})" if language == "en" else (f"📊 **{metrics['stallName']} एकूण व्यवसाय सारांश:**\n"
            f"• एकूण व्यवसाय मूल्य: **₹{metrics['totalBusinessValue']:,.2f}**\n"
            f"• एकूण जमा रक्कम: **₹{metrics['totalReceived']:,.2f}** (सक्रिय बुकिंग्जचा वसुली दर {metrics['collectionRate']}%)\n"
            f"  - 💵 रोख (Cash): **₹{metrics['totalCash']:,.2f}**\n"
            f"  - 📱 UPI: **₹{metrics['totalUpi']:,.2f}**\n"
            f"• ⏳ एकूण येणे बाकी: **₹{metrics['totalPending']:,.2f}**\n"
            f"• एकूण मूर्ती बुकिंग्ज: **{metrics['totalBookings']}** (पूर्ण जमा: {metrics['paidCount']}, चालू: {metrics['bookedCount']})"))
        )

    # 13. DEFAULT SMART FALLBACK
    else:
        answer = (
            (f"📊 **Stall summary:**\n• Booking value: **₹{metrics['totalBusinessValue']:,.2f}**\n• Net receipts: **₹{metrics['totalReceived']:,.2f}** (cash ₹{metrics['totalCash']:,.2f}, UPI ₹{metrics['totalUpi']:,.2f})\n• Outstanding: **₹{metrics['totalPending']:,.2f}**\n• Today: **₹{metrics['todayTotal']:,.2f}** ({metrics['todayBookings']} bookings)" if language == "en" else (f"📊 **स्टॉल संक्षिप्त माहिती:**\n"
            f"• एकूण व्यवसाय: **₹{metrics['totalBusinessValue']:,.2f}**\n"
            f"• एकूण संकलन: **₹{metrics['totalReceived']:,.2f}** (रोख: ₹{metrics['totalCash']:,.2f}, UPI: ₹{metrics['totalUpi']:,.2f})\n"
            f"• येणे बाकी: **₹{metrics['totalPending']:,.2f}**\n"
            f"• आजचे संकलन: **₹{metrics['todayTotal']:,.2f}** ({metrics['todayBookings']} बुकिंग्ज)\n\n"
            f"💡 *टीप: तुम्ही 'aajche sankalan kiti?', 'sarvat jast baki konakade ahe?', किंवा 'shiv ne kiti kelya?' असे प्रश्न विचारू शकता.*"))
        )

    return {
        "success": True,
        "query": q_clean,
        "answer": answer,
        "source": "statistical_engine"
    }

def save_gemini_api_key(api_key: str) -> dict:
    """Save and test the Gemini API key."""
    key = api_key.strip()
    if not key:
        os.environ["GEMINI_API_KEY"] = ""
        settings.GEMINI_API_KEY = ""
        return {"success": True, "message": "API Key काढून टाकण्यात आली आहे.", "configured": False}

    # Test key with a quick ping
    test_res = call_gemini_api("Give a 1-word greeting: Hello", key)
    if not test_res:
        return {"success": False, "message": "Gemini API Key अवैध आहे किंवा इंटरनेटशी संपर्क होत नाही. कृपया योग्य Key टाका.", "configured": False}

    os.environ["GEMINI_API_KEY"] = key
    settings.GEMINI_API_KEY = key
    
    # Try updating .env file
    try:
        env_path = os.path.join(os.path.dirname(__file__), "..", "..", ".env")
        if os.path.exists(env_path):
            with open(env_path, "r", encoding="utf-8") as f:
                content = f.read()
            if "GEMINI_API_KEY=" in content:
                lines = content.splitlines()
                new_lines = [
                    f"GEMINI_API_KEY={key}" if l.startswith("GEMINI_API_KEY=") else l
                    for l in lines
                ]
                with open(env_path, "w", encoding="utf-8") as f:
                    f.write("\n".join(new_lines) + "\n")
            else:
                with open(env_path, "a", encoding="utf-8") as f:
                    f.write(f"\nGEMINI_API_KEY={key}\n")
    except Exception as e:
        print(f"[Save API Key .env Warning] {e}")

    return {
        "success": True,
        "message": "🎉 Gemini 1.5 Flash AI API यशस्वीरीत्या जोडली गेली आहे!",
        "configured": True
    }
