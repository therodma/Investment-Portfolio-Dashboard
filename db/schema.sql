-- Production PostgreSQL Schema for Portfolio Intelligence Quantitative Platform

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  username VARCHAR(100) UNIQUE,
  name VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  cash_balance NUMERIC(18, 2) NOT NULL DEFAULT 10000.00,
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  risk_tolerance VARCHAR(32) NOT NULL DEFAULT 'Moderate',
  investment_goal VARCHAR(64) NOT NULL DEFAULT 'Long-term Growth',
  target_horizon VARCHAR(32) NOT NULL DEFAULT '10+ Years',
  bio TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portfolios (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  benchmark_ticker VARCHAR(16) NOT NULL DEFAULT 'SPY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_portfolios_user_id ON portfolios(user_id);

CREATE TABLE IF NOT EXISTS holdings (
  id VARCHAR(64) PRIMARY KEY,
  portfolio_id VARCHAR(64) NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  ticker VARCHAR(16) NOT NULL,
  company_name VARCHAR(200) NOT NULL,
  shares NUMERIC(18, 6) NOT NULL CHECK (shares > 0),
  purchase_price NUMERIC(18, 6) NOT NULL CHECK (purchase_price > 0),
  sector VARCHAR(64) NOT NULL DEFAULT 'Equities',
  asset_type VARCHAR(16) NOT NULL DEFAULT 'stock',
  added_at DATE NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (portfolio_id, ticker)
);

CREATE INDEX IF NOT EXISTS idx_holdings_portfolio_id ON holdings(portfolio_id);

CREATE TABLE IF NOT EXISTS portfolio_transactions (
  id VARCHAR(64) PRIMARY KEY,
  portfolio_id VARCHAR(64) NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('BUY', 'SELL', 'DEPOSIT', 'WITHDRAWAL', 'DIVIDEND', 'SPLIT')),
  tx_date DATE NOT NULL,
  ticker VARCHAR(16),
  shares NUMERIC(18, 6),
  price NUMERIC(18, 6),
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  split_ratio NUMERIC(12, 6),
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_portfolio_date ON portfolio_transactions(portfolio_id, tx_date DESC);

CREATE TABLE IF NOT EXISTS market_daily_bars (
  ticker VARCHAR(16) NOT NULL,
  bar_date DATE NOT NULL,
  open_price NUMERIC(18, 6) NOT NULL,
  high_price NUMERIC(18, 6) NOT NULL,
  low_price NUMERIC(18, 6) NOT NULL,
  close_price NUMERIC(18, 6) NOT NULL,
  adj_close_price NUMERIC(18, 6) NOT NULL,
  volume BIGINT NOT NULL DEFAULT 0,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (ticker, bar_date)
);

CREATE INDEX IF NOT EXISTS idx_market_bars_date ON market_daily_bars(bar_date);

CREATE TABLE IF NOT EXISTS quant_analytics_snapshots (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  portfolio_id VARCHAR(64) NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  module_name VARCHAR(48) NOT NULL,
  config_hash VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL,
  execution_ms NUMERIC(10, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quant_snapshots_lookup ON quant_analytics_snapshots(portfolio_id, module_name, config_hash);
