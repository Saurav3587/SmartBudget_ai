import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .database import Base, engine, ensure_user_schema
from . import models
from .rate_limit import add_rate_limiting

from .routes.auth import router as auth_router
from .routes.income import router as income_router
from .routes.expense import router as expense_router
from .routes.dashboard import router as dashboard_router
from .routes.analytics import router as analytics_router
from .routes.insights import router as insights_router
from .routes.transactions import router as transactions_router
from .routes.watchlist import router as watchlist_router
from .routes.market import router as market_router
from .routes.holdings import router as holdings_router
from .routes.imports import router as imports_router
from .routes.notifications import router as notifications_router

# Create database tables & run lightweight column migrations
Base.metadata.create_all(bind=engine)
ensure_user_schema()


# Create FastAPI application
app = FastAPI(
    title="Kuberix API",
    description="AI-powered personal finance and wealth management API",
    version="1.0.0",
)

# Add rate limiting
add_rate_limiting(app)


# CORS: Configurable allowed origins via environment variable with local dev defaults
raw_allowed_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000,http://localhost:8080,http://127.0.0.1:8080"
)
allowed_origins = [origin.strip() for origin in raw_allowed_origins.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"^(?:https?://(?:localhost|127\.0\.0\.1)(?::\d+)?|capacitor://localhost|ionic://localhost|https://smartbudget-ai-9fjl\.onrender\.com)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Routers
app.include_router(auth_router)
app.include_router(income_router)
app.include_router(expense_router)
app.include_router(dashboard_router)
app.include_router(analytics_router)
app.include_router(transactions_router)
app.include_router(watchlist_router)
app.include_router(market_router)
app.include_router(holdings_router)
app.include_router(imports_router)
app.include_router(notifications_router)
# AI Insights Router
app.include_router(
    insights_router,
    prefix="/api"
)


# Health check (supports GET + HEAD for UptimeRobot HTTP and Keyword monitors)
@app.api_route("/api/health", methods=["GET", "HEAD"])
def health():
    return {
        "status": "healthy",
        "application": "Kuberix",
        "version": "1.0.0"
    }


# Mount React frontend static files
frontend_dir = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "..",
        "..",
        "frontend-react",
        "dist"
    )
)

if os.path.isdir(frontend_dir):
    app.mount(
        "/",
        StaticFiles(
            directory=frontend_dir,
            html=True
        ),
        name="frontend"
    )

