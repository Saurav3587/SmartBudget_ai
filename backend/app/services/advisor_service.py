import json
import logging
import os
import urllib.request
import urllib.error
from typing import Any, Dict, List
from dotenv import load_dotenv

load_dotenv()
logger = logging.getLogger(__name__)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()


def format_inr(val: float) -> str:
    """Format float into clean Indian Rupee string."""
    try:
        val = round(float(val), 2)
        return f"₹{val:,.2f}"
    except (ValueError, TypeError):
        return "₹0.00"


def generate_fallback_financial_advice(query: str, metrics: Dict[str, Any]) -> str:
    """
    Intelligent rule-based financial advice engine that incorporates live financial stats.
    Executes seamlessly when an external LLM key is absent or unreachable.
    """
    q = (query or "").lower().strip()
    
    total_income = float(metrics.get("total_income", 0.0))
    total_expenses = float(metrics.get("total_expenses", 0.0))
    net_savings = max(0.0, total_income - total_expenses)
    savings_rate = round((net_savings / total_income * 100), 1) if total_income > 0 else 0.0
    
    top_cat = metrics.get("top_category", "discretionary spending")
    top_cat_amount = float(metrics.get("top_category_amount", 0.0))
    top_cat_pct = round((top_cat_amount / total_expenses * 100), 1) if total_expenses > 0 else 0.0
    
    overall_limit = float(metrics.get("overall_budget_limit", 35000.0))
    remaining_budget = max(0.0, overall_limit - total_expenses)
    utilization_pct = round((total_expenses / overall_limit * 100), 1) if overall_limit > 0 else 0.0

    # 1. Saving money / Cutting expenses
    if any(k in q for k in ["save", "cut", "reduce", "less", "more money", "trim"]):
        if top_cat_amount > 0:
            potential_15_cut = round(top_cat_amount * 0.15)
            return (
                f"Based on your current records, your biggest outflow is **{top_cat.title()}** at "
                f"**{format_inr(top_cat_amount)}** ({top_cat_pct}% of total spending).\n\n"
                f"**Action Plan to Save More:**\n"
                f"• Target a 15% reduction in **{top_cat.title()}**, which puts **{format_inr(potential_15_cut)}** back into your wallet this month.\n"
                f"• Set a weekly cap of **{format_inr(top_cat_amount / 4.5)}** for this category.\n"
                f"• Your current net savings stand at **{format_inr(net_savings)}** ({savings_rate}% savings rate)."
            )
        return (
            f"To boost your monthly savings, track all recurring discretionary costs. "
            f"Currently your net savings stand at **{format_inr(net_savings)}** ({savings_rate}% savings rate). "
            f"Aim to divert at least 20% of your earnings to savings on salary day before spending!"
        )

    # 2. Budget status / Pacing / Overspending
    if any(k in q for k in ["budget", "pace", "limit", "threshold", "runway"]):
        status = "Pacing safely" if utilization_pct <= 70 else ("Approaching limit" if utilization_pct <= 90 else "Budget threshold exceeded")
        return (
            f"**Budget Pacing Status: {status} ({utilization_pct}% used)**\n\n"
            f"• Monthly Budget Cap: **{format_inr(overall_limit)}**\n"
            f"• Total Outflows Recorded: **{format_inr(total_expenses)}**\n"
            f"• Remaining Runway: **{format_inr(remaining_budget)}**\n\n"
            + ("You're in the green zone! Keep daily discretionary spending steady." if utilization_pct <= 70 else "Consider pausing non-essential purchases until next month.")
        )

    # 3. Emergency fund / Safety net
    if any(k in q for k in ["emergency", "safety", "buffer", "reserve", "rainy day"]):
        monthly_base = total_expenses if total_expenses > 0 else (total_income * 0.7 if total_income > 0 else 25000)
        target_3mo = format_inr(monthly_base * 3)
        target_6mo = format_inr(monthly_base * 6)
        return (
            f"**Emergency Fund Blueprint:**\n\n"
            f"Based on your monthly expense pace of **{format_inr(monthly_base)}**:\n"
            f"• **3-Month Baseline Buffer:** {target_3mo} (covers essentials like rent, utilities, food)\n"
            f"• **6-Month Complete Buffer:** {target_6mo} (maximum peace-of-mind safety net)\n\n"
            f"💡 Keep this in a liquid high-yield savings account or overnight debt fund, separate from your daily checking account."
        )

    # 4. 50/30/20 Rule
    if any(k in q for k in ["50/30/20", "rule", "split", "formula", "allocation"]):
        income_base = total_income if total_income > 0 else 50000
        needs = format_inr(income_base * 0.50)
        wants = format_inr(income_base * 0.30)
        savings = format_inr(income_base * 0.20)
        return (
            f"**50/30/20 Wealth Allocation Framework** for **{format_inr(income_base)}** monthly income:\n\n"
            f"• **50% Needs ({needs}):** Rent, groceries, utilities, loan repayments, transport\n"
            f"• **30% Wants ({wants}):** Dining out, entertainment, shopping, subscriptions\n"
            f"• **20% Savings & Wealth ({savings}):** Emergency fund, SIPs, retirement investments\n\n"
            f"Your current savings rate is **{savings_rate}%**."
        )

    # 5. Top category analysis
    if any(k in q for k in ["top", "category", "dining", "food", "highest"]):
        return (
            f"**Top Expense Analysis:**\n\n"
            f"• Category: **{top_cat.title()}**\n"
            f"• Total Outflow: **{format_inr(top_cat_amount)}**\n"
            f"• Share of Total Expenses: **{top_cat_pct}%**\n\n"
            + (f"Since this represents over half your expenses, trimming 10-20% here will have the highest immediate impact on your wealth building." if top_cat_pct >= 50 else "Maintain a steady tracking habit here to prevent category creep.")
        )

    # 6. Default financial intelligence overview
    return (
        f"**Kuberix Wealth Snapshot:**\n\n"
        f"• **Income Recorded:** {format_inr(total_income)}\n"
        f"• **Total Expenses:** {format_inr(total_expenses)}\n"
        f"• **Net Savings:** {format_inr(net_savings)} ({savings_rate}% savings rate)\n"
        f"• **Top Spending Center:** {top_cat.title()} ({format_inr(top_cat_amount)})\n\n"
        f"You can ask me how to save ₹5,000 more, calculate your 50/30/20 split, or assess your emergency fund runway!"
    )


def query_gemini_advisor(
    user_message: str,
    conversation_history: List[Dict[str, str]],
    metrics: Dict[str, Any]
) -> Dict[str, Any]:
    """
    Sends the user question and structured financial context to Google Gemini.
    Falls back gracefully to the rule-based financial engine if API key is not configured or network fails.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip() or GEMINI_API_KEY

    # Build prompt with rich financial numbers
    total_income = metrics.get("total_income", 0.0)
    total_expenses = metrics.get("total_expenses", 0.0)
    net_savings = max(0.0, total_income - total_expenses)
    savings_rate = round((net_savings / total_income * 100), 1) if total_income > 0 else 0.0
    top_cat = metrics.get("top_category", "None")
    top_cat_amount = metrics.get("top_category_amount", 0.0)
    budget_limit = metrics.get("overall_budget_limit", 35000.0)
    categories_breakdown = metrics.get("categories_breakdown", {})

    system_instruction = (
        "You are Kuberix AI Advisor, a knowledgeable, encouraging, and highly practical personal wealth and financial intelligence mentor. "
        "You are embedded inside the Kuberix financial app.\n"
        "Guidelines:\n"
        "1. Always use Indian Rupee (₹) by default with clean formatting (e.g. ₹15,000).\n"
        "2. Directly incorporate the user's live financial data provided below into your answers.\n"
        "3. Provide actionable, concise advice. Use short paragraphs and clear bullet points.\n"
        "4. Tone is empowering, respectful, concise, and focused on building sustainable wealth.\n\n"
        f"--- USER'S LIVE FINANCIAL CONTEXT ---\n"
        f"• Monthly Income: {format_inr(total_income)}\n"
        f"• Monthly Expenses: {format_inr(total_expenses)}\n"
        f"• Net Liquid Savings: {format_inr(net_savings)} (Savings Rate: {savings_rate}%)\n"
        f"• Highest Expense Category: {str(top_cat).title()} ({format_inr(top_cat_amount)})\n"
        f"• Overall Monthly Budget Threshold: {format_inr(budget_limit)}\n"
        f"• Category Breakdown: {json.dumps(categories_breakdown)}\n"
        "------------------------------------"
    )

    if not api_key:
        logger.info("GEMINI_API_KEY is not set. Generating advice via local Financial Intelligence Engine.")
        fallback_reply = generate_fallback_financial_advice(user_message, metrics)
        return {
            "reply": fallback_reply,
            "source": "rules_engine",
            "metrics_summary": {
                "income": total_income,
                "expenses": total_expenses,
                "savings_rate": savings_rate
            }
        }

    # Format conversation history for Gemini API
    gemini_contents = []
    if conversation_history:
        for msg in conversation_history[-6:]:  # Keep recent context
            role = "user" if msg.get("role") == "user" else "model"
            content = msg.get("content", "").strip()
            if content:
                gemini_contents.append({
                    "role": role,
                    "parts": [{"text": content}]
                })

    gemini_contents.append({
        "role": "user",
        "parts": [{"text": user_message}]
    })

    request_payload = {
        "contents": gemini_contents,
        "systemInstruction": {
            "parts": [{"text": system_instruction}]
        },
        "generationConfig": {
            "temperature": 0.4,
            "maxOutputTokens": 700
        }
    }

    # Try active, low-latency models supported on Google Gemini API
    models_to_try = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3-flash-preview"]

    for model_name in models_to_try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
        try:
            req = urllib.request.Request(
                url,
                data=json.dumps(request_payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                method="POST"
            )
            with urllib.request.urlopen(req, timeout=8) as response:
                if response.status == 200:
                    res_body = json.loads(response.read().decode("utf-8"))
                    candidates = res_body.get("candidates", [])
                    if candidates and "content" in candidates[0]:
                        parts = candidates[0]["content"].get("parts", [])
                        if parts and "text" in parts[0]:
                            return {
                                "reply": parts[0]["text"],
                                "source": f"gemini ({model_name})",
                                "metrics_summary": {
                                    "income": total_income,
                                    "expenses": total_expenses,
                                    "savings_rate": savings_rate
                                }
                            }
        except urllib.error.HTTPError as http_err:
            logger.warning("Gemini API HTTP Error on %s: %s", model_name, http_err.reason)
            if http_err.code in (400, 401, 403):
                break
        except Exception as e:
            logger.warning("Gemini API connection error on %s: %s", model_name, str(e))

    # Graceful fallback if Gemini call fails
    logger.info("Falling back to local Financial Intelligence Engine after Gemini request failed.")
    fallback_reply = generate_fallback_financial_advice(user_message, metrics)
    return {
        "reply": fallback_reply,
        "source": "rules_engine",
        "metrics_summary": {
            "income": total_income,
            "expenses": total_expenses,
            "savings_rate": savings_rate
        }
    }
