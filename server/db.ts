import { Holding, Portfolio, PortfolioTransaction, StockDetail, TransactionType, User } from '../src/types.js';
import { fetchLiveMarketStock } from './stockFetcher.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordAgainstStored(plain: string, stored: string): { valid: boolean; needsRehash: boolean } {
  if (!stored) return { valid: false, needsRehash: false };
  if (stored.startsWith('scrypt:')) {
    const parts = stored.split(':');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, hexHash] = parts;
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(plain, salt, 64);
    if (expected.length !== actual.length) return { valid: false, needsRehash: false };
    return { valid: crypto.timingSafeEqual(expected, actual), needsRehash: false };
  }
  // Legacy plaintext compatibility: constant-time digest comparison, then upgrade to scrypt hash
  const a = crypto.createHash('sha256').update(plain, 'utf8').digest();
  const b = crypto.createHash('sha256').update(stored, 'utf8').digest();
  const match = crypto.timingSafeEqual(a, b);
  return { valid: match, needsRehash: match };
}

// Pre-populated market tickers database with detailed financial metrics
export const MARKET_STOCKS: Record<string, StockDetail> = {
  AAPL: {
    ticker: 'AAPL',
    name: 'Apple Inc.',
    sector: 'Technology',
    assetType: 'stock',
    price: 228.45,
    changeDay: 3.12,
    changeDayPercent: 1.38,
    marketCap: 3480000000000,
    peRatio: 33.4,
    dividendYield: 0.44,
    fiftyTwoWeekHigh: 237.23,
    fiftyTwoWeekLow: 164.08,
    description: 'Apple Inc. designs, manufactures, and markets smartphones, personal computers, tablets, wearables, and accessories, and sells a variety of related services.',
    avgVolume: '48.2M',
    historicalPrices: [
      { date: '6M ago', price: 180.20 },
      { date: '5M ago', price: 188.50 },
      { date: '4M ago', price: 195.10 },
      { date: '3M ago', price: 210.30 },
      { date: '2M ago', price: 222.80 },
      { date: '1M ago', price: 224.10 },
      { date: 'Today', price: 228.45 },
    ]
  },
  NVDA: {
    ticker: 'NVDA',
    name: 'NVIDIA Corporation',
    sector: 'Technology',
    assetType: 'stock',
    price: 124.60,
    changeDay: 4.85,
    changeDayPercent: 4.05,
    marketCap: 3060000000000,
    peRatio: 64.2,
    dividendYield: 0.03,
    fiftyTwoWeekHigh: 140.76,
    fiftyTwoWeekLow: 45.42,
    description: 'NVIDIA Corporation is a pioneer in GPU-accelerated computing, AI chipsets, data center architectures, and autonomous vehicles.',
    avgVolume: '62.5M',
    historicalPrices: [
      { date: '6M ago', price: 68.40 },
      { date: '5M ago', price: 82.10 },
      { date: '4M ago', price: 91.50 },
      { date: '3M ago', price: 115.00 },
      { date: '2M ago', price: 128.20 },
      { date: '1M ago', price: 118.90 },
      { date: 'Today', price: 124.60 },
    ]
  },
  MSFT: {
    ticker: 'MSFT',
    name: 'Microsoft Corporation',
    sector: 'Technology',
    assetType: 'stock',
    price: 432.10,
    changeDay: -1.45,
    changeDayPercent: -0.33,
    marketCap: 3210000000000,
    peRatio: 35.8,
    dividendYield: 0.69,
    fiftyTwoWeekHigh: 468.35,
    fiftyTwoWeekLow: 327.00,
    description: 'Microsoft develops software, hardware, services, and cloud solutions including Azure, Windows, Microsoft 365, and AI Copilot platform.',
    avgVolume: '21.4M',
    historicalPrices: [
      { date: '6M ago', price: 405.00 },
      { date: '5M ago', price: 415.20 },
      { date: '4M ago', price: 425.60 },
      { date: '3M ago', price: 448.90 },
      { date: '2M ago', price: 442.10 },
      { date: '1M ago', price: 436.00 },
      { date: 'Today', price: 432.10 },
    ]
  },
  AMZN: {
    ticker: 'AMZN',
    name: 'Amazon.com Inc.',
    sector: 'Consumer Cyclical',
    assetType: 'stock',
    price: 178.90,
    changeDay: 2.15,
    changeDayPercent: 1.22,
    marketCap: 1860000000000,
    peRatio: 41.5,
    dividendYield: 0.00,
    fiftyTwoWeekHigh: 201.20,
    fiftyTwoWeekLow: 118.35,
    description: 'Amazon focuses on e-commerce, cloud computing (AWS), digital streaming, online advertising, and artificial intelligence.',
    avgVolume: '35.8M',
    historicalPrices: [
      { date: '6M ago', price: 170.00 },
      { date: '5M ago', price: 175.40 },
      { date: '4M ago', price: 184.20 },
      { date: '3M ago', price: 193.50 },
      { date: '2M ago', price: 186.10 },
      { date: '1M ago', price: 174.20 },
      { date: 'Today', price: 178.90 },
    ]
  },
  GOOGL: {
    ticker: 'GOOGL',
    name: 'Alphabet Inc.',
    sector: 'Technology',
    assetType: 'stock',
    price: 168.30,
    changeDay: -0.85,
    changeDayPercent: -0.50,
    marketCap: 2090000000000,
    peRatio: 24.1,
    dividendYield: 0.48,
    fiftyTwoWeekHigh: 191.75,
    fiftyTwoWeekLow: 120.21,
    description: 'Alphabet Inc. operates Google Search, YouTube, Android, Google Cloud, Waymo, and Gemini AI technologies.',
    avgVolume: '28.1M',
    historicalPrices: [
      { date: '6M ago', price: 142.10 },
      { date: '5M ago', price: 153.80 },
      { date: '4M ago', price: 171.20 },
      { date: '3M ago', price: 182.40 },
      { date: '2M ago', price: 175.10 },
      { date: '1M ago', price: 166.40 },
      { date: 'Today', price: 168.30 },
    ]
  },
  META: {
    ticker: 'META',
    name: 'Meta Platforms Inc.',
    sector: 'Technology',
    assetType: 'stock',
    price: 495.20,
    changeDay: 8.40,
    changeDayPercent: 1.73,
    marketCap: 1250000000000,
    peRatio: 26.8,
    dividendYield: 0.40,
    fiftyTwoWeekHigh: 542.81,
    fiftyTwoWeekLow: 279.40,
    description: 'Meta builds technology that helps people connect, find communities, and grow businesses across Facebook, Instagram, WhatsApp, and Quest VR.',
    avgVolume: '16.9M',
    historicalPrices: [
      { date: '6M ago', price: 390.00 },
      { date: '5M ago', price: 470.10 },
      { date: '4M ago', price: 442.00 },
      { date: '3M ago', price: 501.20 },
      { date: '2M ago', price: 485.50 },
      { date: '1M ago', price: 480.00 },
      { date: 'Today', price: 495.20 },
    ]
  },
  TSLA: {
    ticker: 'TSLA',
    name: 'Tesla Inc.',
    sector: 'Consumer Cyclical',
    assetType: 'stock',
    price: 212.50,
    changeDay: -3.20,
    changeDayPercent: -1.48,
    marketCap: 678000000000,
    peRatio: 61.2,
    dividendYield: 0.00,
    fiftyTwoWeekHigh: 271.00,
    fiftyTwoWeekLow: 138.80,
    description: 'Tesla designs, manufactures, and sells electric vehicles, solar energy systems, energy storage products, and humanoid robotics.',
    avgVolume: '75.1M',
    historicalPrices: [
      { date: '6M ago', price: 188.00 },
      { date: '5M ago', price: 175.20 },
      { date: '4M ago', price: 142.10 },
      { date: '3M ago', price: 180.50 },
      { date: '2M ago', price: 230.10 },
      { date: '1M ago', price: 218.40 },
      { date: 'Today', price: 212.50 },
    ]
  },
  SPY: {
    ticker: 'SPY',
    name: 'SPDR S&P 500 ETF Trust',
    sector: 'Broad Market ETF',
    assetType: 'etf',
    price: 545.60,
    changeDay: 2.80,
    changeDayPercent: 0.52,
    marketCap: 560000000000,
    peRatio: 27.5,
    dividendYield: 1.25,
    fiftyTwoWeekHigh: 565.16,
    fiftyTwoWeekLow: 430.20,
    description: 'SPY tracks the S&P 500 Index, representing 500 of the largest publicly traded U.S. companies across all market sectors.',
    avgVolume: '54.3M',
    historicalPrices: [
      { date: '6M ago', price: 492.00 },
      { date: '5M ago', price: 505.40 },
      { date: '4M ago', price: 512.10 },
      { date: '3M ago', price: 538.20 },
      { date: '2M ago', price: 549.10 },
      { date: '1M ago', price: 540.00 },
      { date: 'Today', price: 545.60 },
    ]
  },
  QQQ: {
    ticker: 'QQQ',
    name: 'Invesco QQQ Trust',
    sector: 'Tech Growth ETF',
    assetType: 'etf',
    price: 472.30,
    changeDay: 5.10,
    changeDayPercent: 1.09,
    marketCap: 285000000000,
    peRatio: 31.2,
    dividendYield: 0.58,
    fiftyTwoWeekHigh: 503.52,
    fiftyTwoWeekLow: 355.10,
    description: 'QQQ tracks the Nasdaq-100 Index, holding top non-financial innovation companies including tech, communications, and consumer discretionary leaders.',
    avgVolume: '38.6M',
    historicalPrices: [
      { date: '6M ago', price: 420.00 },
      { date: '5M ago', price: 440.50 },
      { date: '4M ago', price: 450.10 },
      { date: '3M ago', price: 485.00 },
      { date: '2M ago', price: 478.40 },
      { date: '1M ago', price: 462.10 },
      { date: 'Today', price: 472.30 },
    ]
  },
  VOO: {
    ticker: 'VOO',
    name: 'Vanguard S&P 500 ETF',
    sector: 'Broad Market ETF',
    assetType: 'etf',
    price: 501.10,
    changeDay: 2.60,
    changeDayPercent: 0.52,
    marketCap: 480000000000,
    peRatio: 27.5,
    dividendYield: 1.28,
    fiftyTwoWeekHigh: 519.20,
    fiftyTwoWeekLow: 395.40,
    description: 'VOO offers ultra-low expense ratio access to the 500 largest U.S. corporations with automatic dividend reinvestment potential.',
    avgVolume: '4.8M',
    historicalPrices: [
      { date: '6M ago', price: 451.20 },
      { date: '5M ago', price: 464.00 },
      { date: '4M ago', price: 470.50 },
      { date: '3M ago', price: 494.30 },
      { date: '2M ago', price: 504.10 },
      { date: '1M ago', price: 496.00 },
      { date: 'Today', price: 501.10 },
    ]
  },
  JPM: {
    ticker: 'JPM',
    name: 'JPMorgan Chase & Co.',
    sector: 'Financials',
    assetType: 'stock',
    price: 215.40,
    changeDay: 1.20,
    changeDayPercent: 0.56,
    marketCap: 615000000000,
    peRatio: 12.4,
    dividendYield: 2.14,
    fiftyTwoWeekHigh: 225.48,
    fiftyTwoWeekLow: 143.52,
    description: 'JPMorgan Chase is a global financial services firm providing investment banking, consumer banking, commercial banking, and asset management.',
    avgVolume: '9.2M',
    historicalPrices: [
      { date: '6M ago', price: 175.00 },
      { date: '5M ago', price: 188.40 },
      { date: '4M ago', price: 196.20 },
      { date: '3M ago', price: 204.10 },
      { date: '2M ago', price: 212.80 },
      { date: '1M ago', price: 210.00 },
      { date: 'Today', price: 215.40 },
    ]
  },
  JNJ: {
    ticker: 'JNJ',
    name: 'Johnson & Johnson',
    sector: 'Healthcare',
    assetType: 'stock',
    price: 156.80,
    changeDay: -0.40,
    changeDayPercent: -0.25,
    marketCap: 377000000000,
    peRatio: 22.1,
    dividendYield: 3.16,
    fiftyTwoWeekHigh: 168.96,
    fiftyTwoWeekLow: 143.16,
    description: 'Johnson & Johnson manufactures healthcare products, pharmaceuticals, and medical devices globally with a strong dividend record.',
    avgVolume: '7.1M',
    historicalPrices: [
      { date: '6M ago', price: 158.20 },
      { date: '5M ago', price: 152.40 },
      { date: '4M ago', price: 146.80 },
      { date: '3M ago', price: 148.50 },
      { date: '2M ago', price: 154.20 },
      { date: '1M ago', price: 157.00 },
      { date: 'Today', price: 156.80 },
    ]
  },
  WMT: {
    ticker: 'WMT',
    name: 'Walmart Inc.',
    sector: 'Consumer Staples',
    assetType: 'stock',
    price: 68.45,
    changeDay: 0.65,
    changeDayPercent: 0.96,
    marketCap: 549000000000,
    peRatio: 30.5,
    dividendYield: 1.21,
    fiftyTwoWeekHigh: 71.32,
    fiftyTwoWeekLow: 49.85,
    description: 'Walmart operates omni-channel retail stores, hypermarkets, and e-commerce platforms worldwide.',
    avgVolume: '14.3M',
    historicalPrices: [
      { date: '6M ago', price: 56.10 },
      { date: '5M ago', price: 59.80 },
      { date: '4M ago', price: 62.40 },
      { date: '3M ago', price: 66.80 },
      { date: '2M ago', price: 69.10 },
      { date: '1M ago', price: 67.50 },
      { date: 'Today', price: 68.45 },
    ]
  },
  AMD: {
    ticker: 'AMD',
    name: 'Advanced Micro Devices',
    sector: 'Technology',
    assetType: 'stock',
    price: 138.20,
    changeDay: 3.40,
    changeDayPercent: 2.52,
    marketCap: 223000000000,
    peRatio: 110.4,
    dividendYield: 0.00,
    fiftyTwoWeekHigh: 227.30,
    fiftyTwoWeekLow: 107.08,
    description: 'AMD produces high-performance processors, graphics cards (Radeon), and AI accelerator hardware for cloud and gaming.',
    avgVolume: '45.1M',
    historicalPrices: [
      { date: '6M ago', price: 172.00 },
      { date: '5M ago', price: 180.40 },
      { date: '4M ago', price: 155.10 },
      { date: '3M ago', price: 162.00 },
      { date: '2M ago', price: 145.80 },
      { date: '1M ago', price: 132.00 },
      { date: 'Today', price: 138.20 },
    ]
  },
  XOM: {
    ticker: 'XOM',
    name: 'Exxon Mobil Corporation',
    sector: 'Energy',
    assetType: 'stock',
    price: 118.60,
    changeDay: -1.10,
    changeDayPercent: -0.92,
    marketCap: 470000000000,
    peRatio: 14.1,
    dividendYield: 3.20,
    fiftyTwoWeekHigh: 123.75,
    fiftyTwoWeekLow: 97.48,
    description: 'Exxon Mobil explores for, produces, and refines crude oil and natural gas while expanding renewable energy technology.',
    avgVolume: '13.8M',
    historicalPrices: [
      { date: '6M ago', price: 102.00 },
      { date: '5M ago', price: 110.50 },
      { date: '4M ago', price: 118.20 },
      { date: '3M ago', price: 114.60 },
      { date: '2M ago', price: 116.80 },
      { date: '1M ago', price: 119.50 },
      { date: 'Today', price: 118.60 },
    ]
  }
};

// File-backed persistent Database Store
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

interface DatabaseStore {
  users: User[];
  passwords: Record<string, string>;
  portfolios: Portfolio[];
}

function buildSeededDemoPortfolio(): Portfolio {
  const seedDate = new Date(Date.now() - 365 * 86400 * 1000).toISOString().split('T')[0];
  const nowIso = new Date().toISOString();
  const base: Portfolio = {
    id: 'p_demo',
    userId: 'usr_demo',
    name: 'Core Portfolio',
    holdings: [
      {
        id: 'h_demo_aapl',
        portfolioId: 'p_demo',
        ticker: 'AAPL',
        companyName: MARKET_STOCKS.AAPL.name,
        shares: 15,
        purchasePrice: 175,
        currentPrice: MARKET_STOCKS.AAPL.price,
        sector: MARKET_STOCKS.AAPL.sector,
        assetType: 'stock',
        totalValue: 0,
        totalGainLoss: 0,
        totalGainLossPercent: 0,
        dailyGainLoss: 0,
        dailyGainLossPercent: 0,
        allocationPercent: 0,
        addedAt: seedDate,
      },
      {
        id: 'h_demo_msft',
        portfolioId: 'p_demo',
        ticker: 'MSFT',
        companyName: MARKET_STOCKS.MSFT.name,
        shares: 8,
        purchasePrice: 365,
        currentPrice: MARKET_STOCKS.MSFT.price,
        sector: MARKET_STOCKS.MSFT.sector,
        assetType: 'stock',
        totalValue: 0,
        totalGainLoss: 0,
        totalGainLossPercent: 0,
        dailyGainLoss: 0,
        dailyGainLossPercent: 0,
        allocationPercent: 0,
        addedAt: seedDate,
      },
      {
        id: 'h_demo_nvda',
        portfolioId: 'p_demo',
        ticker: 'NVDA',
        companyName: MARKET_STOCKS.NVDA.name,
        shares: 20,
        purchasePrice: 92,
        currentPrice: MARKET_STOCKS.NVDA.price,
        sector: MARKET_STOCKS.NVDA.sector,
        assetType: 'stock',
        totalValue: 0,
        totalGainLoss: 0,
        totalGainLossPercent: 0,
        dailyGainLoss: 0,
        dailyGainLossPercent: 0,
        allocationPercent: 0,
        addedAt: seedDate,
      },
      {
        id: 'h_demo_spy',
        portfolioId: 'p_demo',
        ticker: 'SPY',
        companyName: MARKET_STOCKS.SPY.name,
        shares: 10,
        purchasePrice: 455,
        currentPrice: MARKET_STOCKS.SPY.price,
        sector: MARKET_STOCKS.SPY.sector,
        assetType: 'etf',
        totalValue: 0,
        totalGainLoss: 0,
        totalGainLossPercent: 0,
        dailyGainLoss: 0,
        dailyGainLossPercent: 0,
        allocationPercent: 0,
        addedAt: seedDate,
      },
    ],
    transactions: [
      {
        id: 'tx_demo_aapl',
        portfolioId: 'p_demo',
        type: 'BUY',
        date: seedDate,
        ticker: 'AAPL',
        shares: 15,
        price: 175,
        amount: 2625,
        note: 'Starter position: 15 shares of AAPL @ $175.00',
        createdAt: nowIso,
      },
      {
        id: 'tx_demo_msft',
        portfolioId: 'p_demo',
        type: 'BUY',
        date: seedDate,
        ticker: 'MSFT',
        shares: 8,
        price: 365,
        amount: 2920,
        note: 'Starter position: 8 shares of MSFT @ $365.00',
        createdAt: nowIso,
      },
      {
        id: 'tx_demo_nvda',
        portfolioId: 'p_demo',
        type: 'BUY',
        date: seedDate,
        ticker: 'NVDA',
        shares: 20,
        price: 92,
        amount: 1840,
        note: 'Starter position: 20 shares of NVDA @ $92.00',
        createdAt: nowIso,
      },
      {
        id: 'tx_demo_spy',
        portfolioId: 'p_demo',
        type: 'BUY',
        date: seedDate,
        ticker: 'SPY',
        shares: 10,
        price: 455,
        amount: 4550,
        note: 'Starter position: 10 shares of SPY @ $455.00',
        createdAt: nowIso,
      },
    ],
    totalValue: 0,
    totalCost: 0,
    totalGainLoss: 0,
    totalGainLossPercent: 0,
    dailyGainLoss: 0,
    dailyGainLossPercent: 0,
    holdingsCount: 4,
    updatedAt: nowIso,
  };
  return recalculatePortfolio(base);
}

function initAndLoadStore(): DatabaseStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_FILE)) {
      const data = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed.users) && parsed.passwords && Array.isArray(parsed.portfolios)) {
        let modified = false;
        // Ensure owner Roderick Ma exists
        const hasOwner = parsed.users.some(
          (u: any) => u.email?.toLowerCase() === 'roderickma2015@gmail.com' || (u.username && u.username.toLowerCase() === 'therodma')
        );
        if (!hasOwner) {
          parsed.users.push({
            id: 'usr_owner',
            email: 'roderickma2015@gmail.com',
            name: 'Roderick Ma',
            username: 'therodma',
            createdAt: new Date().toISOString(),
            cashBalance: 50000,
            currency: 'USD',
            riskTolerance: 'Moderate',
            investmentGoal: 'Long-term Growth',
            bio: 'Lead Investor & Portfolio Architect',
            targetHorizon: '10+ Years'
          });
          parsed.portfolios.push({
            id: 'p_owner',
            userId: 'usr_owner',
            name: 'Main Investment Portfolio',
            holdings: [],
            totalValue: 0,
            totalCost: 0,
            totalGainLoss: 0,
            totalGainLossPercent: 0,
            dailyGainLoss: 0,
            dailyGainLossPercent: 0,
            holdingsCount: 0,
            updatedAt: new Date().toISOString()
          });
          modified = true;
        }

        // Populate Demo Investor starter portfolio only if p_demo is completely empty with no transaction history
        const demoIdx = parsed.portfolios.findIndex((p: any) => p.id === 'p_demo');
        if (demoIdx > -1) {
          const demoPort = parsed.portfolios[demoIdx];
          if ((!demoPort.holdings || demoPort.holdings.length === 0) && (!demoPort.transactions || demoPort.transactions.length === 0)) {
            parsed.portfolios[demoIdx] = buildSeededDemoPortfolio();
            modified = true;
          }
        }

        if (modified) {
          try {
            fs.writeFileSync(STORE_FILE, JSON.stringify(parsed, null, 2), 'utf-8');
          } catch (e) {
            // continue
          }
        }
        return parsed;
      }
    }
  } catch (err) {
    console.error('Error loading persistent store:', err);
  }

  const defaultStore: DatabaseStore = {
    users: [
      {
        id: 'usr_demo',
        email: 'investor@example.com',
        name: 'Alex Morgan',
        username: 'investor',
        createdAt: new Date().toISOString(),
        cashBalance: 25000,
        currency: 'USD',
        riskTolerance: 'Moderate',
        investmentGoal: 'Long-term Growth',
        bio: 'Tech enthusiast and long-term index accumulator.',
        targetHorizon: '10+ Years'
      },
      {
        id: 'usr_owner',
        email: 'roderickma2015@gmail.com',
        name: 'Roderick Ma',
        username: 'therodma',
        createdAt: new Date().toISOString(),
        cashBalance: 50000,
        currency: 'USD',
        riskTolerance: 'Moderate',
        investmentGoal: 'Long-term Growth',
        bio: 'Lead Investor & Portfolio Architect',
        targetHorizon: '10+ Years'
      }
    ],
    passwords: {
      'investor@example.com': hashPassword('password123')
    },
    portfolios: [
      buildSeededDemoPortfolio(),
      {
        id: 'p_owner',
        userId: 'usr_owner',
        name: 'Main Investment Portfolio',
        holdings: [],
        totalValue: 0,
        totalCost: 0,
        totalGainLoss: 0,
        totalGainLossPercent: 0,
        dailyGainLoss: 0,
        dailyGainLossPercent: 0,
        holdingsCount: 0,
        updatedAt: new Date().toISOString()
      }
    ]
  };

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(defaultStore, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing default store:', err);
  }

  return defaultStore;
}

const store = initAndLoadStore();
const users: User[] = store.users;
const passwords: Record<string, string> = store.passwords;
const portfolios: Portfolio[] = store.portfolios;

function persistStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify({ users, passwords, portfolios }, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

// Helper functions for portfolio math recalculation
export function recalculatePortfolio(portfolio: Portfolio): Portfolio {
  let totalValue = 0;
  let totalCost = 0;
  let dailyGainLoss = 0;

  const updatedHoldings = portfolio.holdings.map((h) => {
    const marketInfo = MARKET_STOCKS[h.ticker] || {
      price: h.currentPrice,
      changeDayPercent: 0,
      changeDay: 0,
      name: h.companyName,
      sector: h.sector,
      assetType: h.assetType
    };

    const currentPrice = marketInfo.price;
    const holdingValue = h.shares * currentPrice;
    const holdingCost = h.shares * h.purchasePrice;
    const totalGL = holdingValue - holdingCost;
    const totalGLPercent = holdingCost > 0 ? (totalGL / holdingCost) * 100 : 0;

    const dayChangePerShare = marketInfo.changeDay || (currentPrice * (marketInfo.changeDayPercent / 100));
    const hDailyGL = h.shares * dayChangePerShare;
    const hDailyGLPercent = marketInfo.changeDayPercent;

    totalValue += holdingValue;
    totalCost += holdingCost;
    dailyGainLoss += hDailyGL;

    return {
      ...h,
      currentPrice,
      companyName: marketInfo.name,
      sector: marketInfo.sector,
      assetType: marketInfo.assetType,
      totalValue: Number(holdingValue.toFixed(2)),
      totalGainLoss: Number(totalGL.toFixed(2)),
      totalGainLossPercent: Number(totalGLPercent.toFixed(2)),
      dailyGainLoss: Number(hDailyGL.toFixed(2)),
      dailyGainLossPercent: Number(hDailyGLPercent.toFixed(2)),
      allocationPercent: 0 // set below
    };
  });

  // Calculate allocations
  const holdingsWithAllocation = updatedHoldings.map((h) => ({
    ...h,
    allocationPercent: totalValue > 0 ? Number(((h.totalValue / totalValue) * 100).toFixed(1)) : 0
  }));

  const totalGainLoss = totalValue - totalCost;
  const totalGainLossPercent = totalCost > 0 ? (totalGainLoss / totalCost) * 100 : 0;
  const previousDayValue = totalValue - dailyGainLoss;
  const dailyGainLossPercent = previousDayValue > 0 ? (dailyGainLoss / previousDayValue) * 100 : 0;

  return {
    ...portfolio,
    holdings: holdingsWithAllocation,
    totalValue: Number(totalValue.toFixed(2)),
    totalCost: Number(totalCost.toFixed(2)),
    totalGainLoss: Number(totalGainLoss.toFixed(2)),
    totalGainLossPercent: Number(totalGainLossPercent.toFixed(2)),
    dailyGainLoss: Number(dailyGainLoss.toFixed(2)),
    dailyGainLossPercent: Number(dailyGainLossPercent.toFixed(2)),
    holdingsCount: holdingsWithAllocation.length,
    updatedAt: new Date().toISOString()
  };
}

// Database helper functions
export const db = {
  findUserById: (id: string): User | null => {
    return users.find((u) => u.id === id) || null;
  },

  findUserByEmail: (email: string): User | null => {
    return users.find((u) => u.email.toLowerCase() === email.toLowerCase()) || null;
  },

  findUserByIdentifier: (identifier: string): User | null => {
    if (!identifier) return null;
    const clean = identifier.trim().toLowerCase();
    
    // Exact email match
    const byEmail = users.find((u) => u.email.toLowerCase() === clean);
    if (byEmail) return byEmail;

    // Exact username match
    const byUsername = users.find((u) => (u.username && u.username.toLowerCase() === clean));
    if (byUsername) return byUsername;

    // Exact name match
    const byName = users.find((u) => u.name.toLowerCase() === clean);
    if (byName) return byName;

    // Email prefix match (e.g. roderickma2015 for roderickma2015@gmail.com)
    const byPrefix = users.find((u) => u.email.toLowerCase().split('@')[0] === clean);
    if (byPrefix) return byPrefix;

    // Known alias for developer / owner
    if (['therodma', 'roderickma', 'roderickma2015', 'roderick'].includes(clean)) {
      const owner = users.find(
        (u) => u.email.toLowerCase() === 'roderickma2015@gmail.com' || u.name.toLowerCase().includes('roderick')
      );
      if (owner) return owner;
    }

    // Demo aliases
    if (['investor', 'alex', 'alex morgan', 'demo'].includes(clean)) {
      const demo = users.find((u) => u.email.toLowerCase() === 'investor@example.com');
      if (demo) return demo;
    }

    return null;
  },

  hasPassword: (identifierOrEmail: string): boolean => {
    const user = db.findUserByIdentifier(identifierOrEmail);
    const key = user ? user.email.toLowerCase() : identifierOrEmail.toLowerCase();
    return Boolean(passwords[key]);
  },

  setUserPassword: (identifierOrEmail: string, pass: string): void => {
    const user = db.findUserByIdentifier(identifierOrEmail);
    const key = user ? user.email.toLowerCase() : identifierOrEmail.toLowerCase();
    passwords[key] = hashPassword(pass);
    persistStore();
  },

  createUser: (name: string, email: string, pass: string, profile?: Partial<User>): User => {
    const newUser: User = {
      id: `usr_${Date.now()}`,
      name,
      email: email.toLowerCase(),
      createdAt: new Date().toISOString(),
      cashBalance: typeof profile?.cashBalance === 'number' ? profile.cashBalance : 10000,
      currency: profile?.currency || 'USD',
      riskTolerance: profile?.riskTolerance || 'Moderate',
      investmentGoal: profile?.investmentGoal || 'Long-term Growth',
      bio: profile?.bio || '',
      targetHorizon: profile?.targetHorizon || '10+ Years',
      ...profile
    };
    users.push(newUser);
    passwords[email.toLowerCase()] = hashPassword(pass);

    // Create default starter portfolio (0 holdings)
    const newPortfolio: Portfolio = recalculatePortfolio({
      id: `p_${Date.now()}`,
      userId: newUser.id,
      name: `${name}'s Portfolio`,
      holdings: [],
      totalValue: 0,
      totalCost: 0,
      totalGainLoss: 0,
      totalGainLossPercent: 0,
      dailyGainLoss: 0,
      dailyGainLossPercent: 0,
      holdingsCount: 0,
      updatedAt: new Date().toISOString()
    });
    portfolios.push(newPortfolio);

    persistStore();
    return newUser;
  },

  updateUserProfile: (userId: string, updates: Partial<User>): User | null => {
    const index = users.findIndex((u) => u.id === userId);
    if (index === -1) return null;

    const current = users[index];
    const oldEmail = current.email.toLowerCase();

    // If email is changing, update passwords lookup key
    if (updates.email && updates.email.toLowerCase() !== oldEmail) {
      const newEmail = updates.email.toLowerCase();
      if (passwords[oldEmail]) {
        passwords[newEmail] = passwords[oldEmail];
        delete passwords[oldEmail];
      }
    }

    users[index] = {
      ...current,
      ...updates,
      id: current.id, // ID cannot be changed
      createdAt: current.createdAt // createdAt cannot be changed
    };

    persistStore();
    return users[index];
  },

  createPortfolio: (userId: string, name: string): Portfolio => {
    const newPortfolio: Portfolio = recalculatePortfolio({
      id: `p_${Date.now()}`,
      userId,
      name,
      holdings: [],
      totalValue: 0,
      totalCost: 0,
      totalGainLoss: 0,
      totalGainLossPercent: 0,
      dailyGainLoss: 0,
      dailyGainLossPercent: 0,
      holdingsCount: 0,
      updatedAt: new Date().toISOString()
    });
    portfolios.push(newPortfolio);
    persistStore();
    return newPortfolio;
  },

  verifyPassword: (identifierOrEmail: string, pass: string): boolean => {
    const user = db.findUserByIdentifier(identifierOrEmail);
    const key = user ? user.email.toLowerCase() : identifierOrEmail.toLowerCase();
    const stored = passwords[key];
    if (!stored) return false;
    const result = verifyPasswordAgainstStored(pass, stored);
    if (result.valid && result.needsRehash) {
      passwords[key] = hashPassword(pass);
      persistStore();
    }
    return result.valid;
  },

  getUserPortfolios: async (userId: string): Promise<Portfolio[]> => {
    const userPorts = portfolios.filter((p) => p.userId === userId);
    for (const port of userPorts) {
      for (const h of port.holdings) {
        try {
          const live = await fetchLiveMarketStock(h.ticker);
          if (live) {
            MARKET_STOCKS[h.ticker] = live;
            h.currentPrice = live.price;
            h.companyName = live.name || h.companyName;
          }
        } catch {
          // Keep existing if fetch fails
        }
      }
    }
    return userPorts.map((p) => recalculatePortfolio(p));
  },

  getPortfolioById: async (id: string, forceFresh = false): Promise<Portfolio | null> => {
    const portIndex = portfolios.findIndex((p) => p.id === id);
    if (portIndex === -1) return null;

    const port = portfolios[portIndex];
    for (const h of port.holdings) {
      try {
        const live = await fetchLiveMarketStock(h.ticker, forceFresh);
        if (live) {
          MARKET_STOCKS[h.ticker] = live;
          h.currentPrice = live.price;
          h.companyName = live.name || h.companyName;
        }
      } catch {
        // Keep existing if network issue
      }
    }

    portfolios[portIndex] = recalculatePortfolio(port);
    return portfolios[portIndex];
  },

  addHolding: async (portfolioId: string, ticker: string, shares: number, purchasePrice: number): Promise<Holding | null> => {
    const portIndex = portfolios.findIndex((p) => p.id === portfolioId);
    if (portIndex === -1) return null;

    const tickerUpper = ticker.toUpperCase();
    let stockInfo = await fetchLiveMarketStock(tickerUpper, true);
    if (stockInfo) {
      MARKET_STOCKS[tickerUpper] = stockInfo;
    } else {
      stockInfo = MARKET_STOCKS[tickerUpper];
    }

    if (!stockInfo) {
      stockInfo = {
        ticker: tickerUpper,
        name: `${tickerUpper} Corp`,
        sector: 'Other',
        assetType: 'stock',
        price: purchasePrice,
        changeDay: 0,
        changeDayPercent: 0,
        marketCap: 10000000000,
        peRatio: 20,
        dividendYield: 1.0,
        fiftyTwoWeekHigh: purchasePrice * 1.1,
        fiftyTwoWeekLow: purchasePrice * 0.9,
        description: 'Publicly traded security.',
        avgVolume: '1.2M',
        historicalPrices: []
      };
      MARKET_STOCKS[tickerUpper] = stockInfo;
    }

    const newHolding: Holding = {
      id: `h_${Date.now()}`,
      portfolioId,
      ticker: tickerUpper,
      companyName: stockInfo.name,
      shares,
      purchasePrice,
      currentPrice: stockInfo.price,
      sector: stockInfo.sector,
      assetType: stockInfo.assetType,
      totalValue: shares * stockInfo.price,
      totalGainLoss: (shares * stockInfo.price) - (shares * purchasePrice),
      totalGainLossPercent: ((shares * stockInfo.price) - (shares * purchasePrice)) / (shares * purchasePrice) * 100,
      dailyGainLoss: shares * (stockInfo.changeDay || 0),
      dailyGainLossPercent: stockInfo.changeDayPercent || 0,
      allocationPercent: 0,
      addedAt: new Date().toISOString().split('T')[0]
    };

    // Check if user already holds this ticker, combine or append
    const existingIndex = portfolios[portIndex].holdings.findIndex((h) => h.ticker === tickerUpper);
    if (existingIndex > -1) {
      const existing = portfolios[portIndex].holdings[existingIndex];
      const totalShares = existing.shares + shares;
      const weightedAvgPrice = ((existing.shares * existing.purchasePrice) + (shares * purchasePrice)) / totalShares;

      portfolios[portIndex].holdings[existingIndex] = {
        ...existing,
        shares: totalShares,
        purchasePrice: Number(weightedAvgPrice.toFixed(2)),
        currentPrice: stockInfo.price
      };
    } else {
      portfolios[portIndex].holdings.push(newHolding);
    }

    portfolios[portIndex].transactions = portfolios[portIndex].transactions || [];
    portfolios[portIndex].transactions!.push({
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      portfolioId,
      type: 'BUY',
      date: new Date().toISOString().split('T')[0],
      ticker: tickerUpper,
      shares,
      price: purchasePrice,
      amount: Number((shares * purchasePrice).toFixed(2)),
      note: `Purchased ${shares} shares of ${tickerUpper} @ $${purchasePrice.toFixed(2)}`,
      createdAt: new Date().toISOString()
    });

    portfolios[portIndex] = recalculatePortfolio(portfolios[portIndex]);
    persistStore();
    return newHolding;
  },

  updateHolding: async (portfolioId: string, holdingId: string, shares: number, purchasePrice: number): Promise<boolean> => {
    const portIndex = portfolios.findIndex((p) => p.id === portfolioId);
    if (portIndex === -1) return false;

    const holdingIndex = portfolios[portIndex].holdings.findIndex((h) => h.id === holdingId);
    if (holdingIndex === -1) return false;

    const holding = portfolios[portIndex].holdings[holdingIndex];
    try {
      const live = await fetchLiveMarketStock(holding.ticker);
      if (live) {
        MARKET_STOCKS[holding.ticker] = live;
        holding.currentPrice = live.price;
      }
    } catch {
      // Continue
    }

    portfolios[portIndex].holdings[holdingIndex].shares = shares;
    portfolios[portIndex].holdings[holdingIndex].purchasePrice = purchasePrice;

    portfolios[portIndex] = recalculatePortfolio(portfolios[portIndex]);
    persistStore();
    return true;
  },

  deleteHolding: (portfolioId: string, holdingId: string): boolean => {
    const portIndex = portfolios.findIndex((p) => p.id === portfolioId);
    if (portIndex === -1) return false;

    const removed = portfolios[portIndex].holdings.find((h) => h.id === holdingId);
    if (removed) {
      portfolios[portIndex].transactions = portfolios[portIndex].transactions || [];
      portfolios[portIndex].transactions!.push({
        id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        portfolioId,
        type: 'SELL',
        date: new Date().toISOString().split('T')[0],
        ticker: removed.ticker,
        shares: removed.shares,
        price: removed.currentPrice,
        amount: Number((removed.shares * removed.currentPrice).toFixed(2)),
        note: `Closed position ${removed.ticker} (${removed.shares} shares)`,
        createdAt: new Date().toISOString()
      });
    }

    portfolios[portIndex].holdings = portfolios[portIndex].holdings.filter((h) => h.id !== holdingId);
    portfolios[portIndex] = recalculatePortfolio(portfolios[portIndex]);
    persistStore();
    return true;
  },

  getTransactions: (portfolioId: string): PortfolioTransaction[] => {
    const port = portfolios.find((p) => p.id === portfolioId);
    if (!port) return [];
    return [...(port.transactions || [])].sort((a, b) => b.date.localeCompare(a.date));
  },

  addTransaction: (
    portfolioId: string,
    payload: {
      type: TransactionType;
      date: string;
      ticker?: string;
      shares?: number;
      price?: number;
      amount: number;
      splitRatio?: number;
      note?: string;
    }
  ): PortfolioTransaction | null => {
    const portIndex = portfolios.findIndex((p) => p.id === portfolioId);
    if (portIndex === -1) return null;
    portfolios[portIndex].transactions = portfolios[portIndex].transactions || [];

    const tx: PortfolioTransaction = {
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      portfolioId,
      type: payload.type,
      date: payload.date,
      ticker: payload.ticker ? payload.ticker.toUpperCase() : undefined,
      shares: payload.shares,
      price: payload.price,
      amount: Number(payload.amount.toFixed(2)),
      splitRatio: payload.splitRatio,
      note: payload.note || '',
      createdAt: new Date().toISOString(),
    };

    // Apply stock split directly to existing holding if SPLIT and ratio > 0
    if (tx.type === 'SPLIT' && tx.ticker && tx.splitRatio && tx.splitRatio > 0) {
      const hIdx = portfolios[portIndex].holdings.findIndex((h) => h.ticker === tx.ticker);
      if (hIdx > -1) {
        const h = portfolios[portIndex].holdings[hIdx];
        h.shares = Number((h.shares * tx.splitRatio).toFixed(6));
        h.purchasePrice = Number((h.purchasePrice / tx.splitRatio).toFixed(4));
      }
      portfolios[portIndex] = recalculatePortfolio(portfolios[portIndex]);
    }

    portfolios[portIndex].transactions!.push(tx);
    persistStore();
    return tx;
  },

  deleteTransaction: (portfolioId: string, txId: string): boolean => {
    const portIndex = portfolios.findIndex((p) => p.id === portfolioId);
    if (portIndex === -1) return false;
    const prev = portfolios[portIndex].transactions || [];
    portfolios[portIndex].transactions = prev.filter((t) => t.id !== txId);
    persistStore();
    return portfolios[portIndex].transactions!.length < prev.length;
  },

  searchStocks: async (query: string): Promise<StockDetail[]> => {
    const q = query.trim().toUpperCase();
    if (!q) {
      const popular = Object.values(MARKET_STOCKS).slice(0, 10);
      return popular;
    }

    const filtered = Object.values(MARKET_STOCKS).filter((s) =>
      s.ticker.includes(q) || s.name.toUpperCase().includes(q) || s.sector.toUpperCase().includes(q)
    );

    // If query looks like a specific stock ticker, fetch live real-time quote
    if (/^[A-Z0-9.\-]{1,6}$/.test(q)) {
      const live = await fetchLiveMarketStock(q);
      if (live) {
        MARKET_STOCKS[live.ticker] = live;
        const existingIdx = filtered.findIndex((s) => s.ticker === live.ticker);
        if (existingIdx > -1) {
          filtered[existingIdx] = live;
        } else {
          filtered.unshift(live);
        }
      }
    }

    return filtered;
  },

  getStockByTicker: async (ticker: string, forceFresh = false): Promise<StockDetail | null> => {
    const symbol = ticker.toUpperCase();
    const live = await fetchLiveMarketStock(symbol, forceFresh);
    if (live) {
      MARKET_STOCKS[symbol] = live;
      return live;
    }
    return MARKET_STOCKS[symbol] || null;
  }
};
