from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import Base, engine
from . import models

from .routes.auth import router as auth_router
from .routes.income import router as income_router
from .routes.expense import router as expense_router
from .routes.dashboard import router as dashboard_router
from .routes.analytics import router as analytics_router
from .routes.insights import router as insights_router
from .routes.transactions import router as transactions_router
from .routes.watchlist import router as watchlist_router
from .routes.market import router as market_router

# Create database tables
Base.metadata.create_all(bind=engine)


# Create FastAPI application
app = FastAPI(
    title="SmartBudget_AI API",
    description="AI-powered personal finance management API",
    version="1.0.0",
)


# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:5500",
        "http://localhost:5500",
    ],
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
# AI Insights Router
app.include_router(
    insights_router,
    prefix="/api"
)


# Root endpoint
@app.get("/")
def root():
    return {
        "application": "SmartBudget_AI",
        "version": "1.0.0",
        "status": "online"
    }


# Health check
@app.get("/api/health")
def health():
    return {
        "status": "healthy"
    }