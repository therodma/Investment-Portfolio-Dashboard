import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { db } from './server/db.js';
import { getGeminiClient } from './server/modules/aiService.js';
import { createQuantRouter } from './server/modules/quantRoutes.js';
import { OPENAPI_SPEC, renderSwaggerHtml } from './server/openapi.js';
import { Portfolio } from './src/types.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

// Health check endpoints for container and reverse proxy probes
app.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// OpenAPI & Swagger Documentation
app.get('/api/openapi.json', (req: Request, res: Response) => {
  res.json(OPENAPI_SPEC);
});

app.get('/api/docs', (req: Request, res: Response) => {
  res.type('text/html').send(renderSwaggerHtml());
});

// Token validation helper
function getUserIdFromReq(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer token_')) {
    const tokenPayload = authHeader.replace('Bearer token_', '');
    // Try by ID first
    const userById = db.findUserById(tokenPayload);
    if (userById) return userById.id;
    // Try by email or username
    const userByIdentifier = db.findUserByIdentifier(tokenPayload);
    if (userByIdentifier) return userByIdentifier.id;
  }
  return null;
}

// -------------------------------------------------------------
// REST API ENDPOINTS
// -------------------------------------------------------------

// Track consecutive failed login attempts per canonical email or identifier
const failedLoginAttempts = new Map<string, number>();

// 1. Authentication APIs
app.post('/api/auth/signup', (req: Request, res: Response) => {
  const { name, email, username, password, cashBalance, currency, riskTolerance, investmentGoal, bio, targetHorizon } = req.body;
  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !name.trim() || !email.trim() || !password) {
    res.status(400).json({ error: 'Name, email, and password are required.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    return;
  }

  const existing = db.findUserByIdentifier(email) || (typeof username === 'string' && username.trim() ? db.findUserByIdentifier(username) : null);
  if (existing) {
    res.status(400).json({ error: 'An account with this email or username already exists.' });
    return;
  }

  const user = db.createUser(name.trim(), email.trim(), password, {
    username: typeof username === 'string' && username.trim() ? username.trim() : undefined,
    cashBalance: typeof cashBalance === 'number' ? cashBalance : 10000,
    currency: currency || 'USD',
    riskTolerance: riskTolerance || 'Moderate',
    investmentGoal: investmentGoal || 'Long-term Growth',
    bio: bio || '',
    targetHorizon: targetHorizon || '10+ Years'
  });

  const token = `token_${user.id}`;
  res.json({ user, token });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { email, username, identifier: rawId, password } = req.body;
  const rawIdentifier = rawId ?? email ?? username ?? '';
  const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';

  if (!identifier || typeof password !== 'string' || !password) {
    res.status(400).json({ error: 'Username/Email and password are required.' });
    return;
  }

  const user = db.findUserByIdentifier(identifier);

  if (!user) {
    const attemptKey = identifier.toLowerCase();
    const attempts = (failedLoginAttempts.get(attemptKey) || 0) + 1;
    failedLoginAttempts.set(attemptKey, attempts);
    res.status(401).json({
      error:
        attempts >= 2
          ? 'Unable to log in after 2 attempts. Verify your username/email or choose Reset Password.'
          : 'Invalid username/email or password. Please check your details and try again.',
      failedAttempts: attempts,
      canResetPassword: attempts >= 2
    });
    return;
  }

  const attemptKey = user.email.toLowerCase();
  if (!db.hasPassword(user.email)) {
    // Seeded account without an initial password yet claims the first supplied password
    db.setUserPassword(user.email, password);
  } else {
    const isPasswordValid = db.verifyPassword(user.email, password);
    if (!isPasswordValid) {
      const attempts = (failedLoginAttempts.get(attemptKey) || 0) + 1;
      failedLoginAttempts.set(attemptKey, attempts);
      res.status(401).json({
        error:
          attempts >= 2
            ? 'Invalid password. After 2 failed login attempts, you can choose to reset your password.'
            : 'Invalid password (1 of 2 failed attempts). Please try again.',
        failedAttempts: attempts,
        canResetPassword: attempts >= 2
      });
      return;
    }
  }

  failedLoginAttempts.delete(attemptKey);
  failedLoginAttempts.delete(identifier.toLowerCase());

  const token = `token_${user.id}`;
  res.json({ user, token });
});

app.post('/api/auth/reset-password', (req: Request, res: Response) => {
  const { identifier: rawId, email, username, newPassword } = req.body;
  const rawIdentifier = rawId ?? email ?? username ?? '';
  const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';

  if (!identifier || typeof newPassword !== 'string' || !newPassword) {
    res.status(400).json({ error: 'Username or Email and new password are required.' });
    return;
  }

  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    return;
  }

  const user = db.findUserByIdentifier(identifier);
  if (!user) {
    res.status(404).json({
      error: 'No account found with that username or email. Check your spelling or sign up for a new account.'
    });
    return;
  }

  db.setUserPassword(user.email, newPassword);
  failedLoginAttempts.delete(user.email.toLowerCase());
  failedLoginAttempts.delete(identifier.toLowerCase());

  const token = `token_${user.id}`;
  res.json({ user, token, message: 'Password updated successfully!' });
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const user = db.findUserById(userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user });
});

app.put('/api/auth/profile', (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const { name, email, cashBalance, currency, riskTolerance, investmentGoal, bio, targetHorizon } = req.body;
  
  if (email) {
    const existing = db.findUserByEmail(email);
    if (existing && existing.id !== userId) {
      res.status(400).json({ error: 'This email is already taken by another account.' });
      return;
    }
  }

  const updatedUser = db.updateUserProfile(userId, {
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    ...(typeof cashBalance === 'number' ? { cashBalance } : {}),
    ...(currency ? { currency } : {}),
    ...(riskTolerance ? { riskTolerance } : {}),
    ...(investmentGoal ? { investmentGoal } : {}),
    ...(bio !== undefined ? { bio } : {}),
    ...(targetHorizon ? { targetHorizon } : {})
  });

  if (!updatedUser) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  res.json({ user: updatedUser });
});

// 2. Portfolio Management APIs
app.get('/api/portfolios', async (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.json([]);
    return;
  }
  let userPortfolios = await db.getUserPortfolios(userId);
  if (userPortfolios.length === 0) {
    const user = db.findUserById(userId);
    const portName = user ? `${user.name}'s Portfolio` : 'Personal Portfolio';
    const newPort = db.createPortfolio(userId, portName);
    userPortfolios = [newPort];
  }
  res.json(userPortfolios);
});

app.get('/api/portfolios/:id', async (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const forceFresh = req.query.fresh === 'true';
  const portfolio = await db.getPortfolioById(req.params.id, forceFresh);
  if (!portfolio) {
    res.status(404).json({ error: 'Portfolio not found' });
    return;
  }
  if (portfolio.userId !== userId) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  res.json(portfolio);
});

app.post('/api/portfolios/:id/holdings', async (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const existingPort = await db.getPortfolioById(req.params.id);
  if (!existingPort) {
    res.status(404).json({ error: 'Portfolio not found.' });
    return;
  }
  if (existingPort.userId !== userId) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  const { ticker, shares, purchasePrice } = req.body;
  if (!ticker || !shares || !purchasePrice || shares <= 0 || purchasePrice <= 0) {
    res.status(400).json({ error: 'Please provide valid ticker, shares, and purchase price.' });
    return;
  }

  const holding = await db.addHolding(req.params.id, ticker, Number(shares), Number(purchasePrice));
  if (!holding) {
    res.status(404).json({ error: 'Portfolio not found.' });
    return;
  }

  const updatedPortfolio = await db.getPortfolioById(req.params.id);
  res.json(updatedPortfolio);
});

app.put('/api/portfolios/:id/holdings/:holdingId', async (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const existingPort = await db.getPortfolioById(req.params.id);
  if (!existingPort) {
    res.status(404).json({ error: 'Portfolio not found.' });
    return;
  }
  if (existingPort.userId !== userId) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  const { shares, purchasePrice } = req.body;
  if (!shares || !purchasePrice || shares <= 0 || purchasePrice <= 0) {
    res.status(400).json({ error: 'Valid shares and purchase price required.' });
    return;
  }

  const success = await db.updateHolding(req.params.id, req.params.holdingId, Number(shares), Number(purchasePrice));
  if (!success) {
    res.status(404).json({ error: 'Holding or portfolio not found.' });
    return;
  }

  const updatedPortfolio = await db.getPortfolioById(req.params.id);
  res.json(updatedPortfolio);
});

app.delete('/api/portfolios/:id/holdings/:holdingId', async (req: Request, res: Response) => {
  const userId = getUserIdFromReq(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const existingPort = await db.getPortfolioById(req.params.id);
  if (!existingPort) {
    res.status(404).json({ error: 'Portfolio not found.' });
    return;
  }
  if (existingPort.userId !== userId) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  const success = db.deleteHolding(req.params.id, req.params.holdingId);
  if (!success) {
    res.status(404).json({ error: 'Holding or portfolio not found.' });
    return;
  }

  const updatedPortfolio = await db.getPortfolioById(req.params.id);
  res.json(updatedPortfolio);
});

// 3. Stock Search & Details APIs
app.get('/api/stocks/search', async (req: Request, res: Response) => {
  const query = (req.query.q as string) || '';
  const results = await db.searchStocks(query);
  res.json(results);
});

app.get('/api/stocks/:ticker', async (req: Request, res: Response) => {
  const forceFresh = req.query.fresh === 'true';
  const stock = await db.getStockByTicker(req.params.ticker, forceFresh);
  if (!stock) {
    res.status(404).json({ error: 'Stock ticker not found' });
    return;
  }
  res.json(stock);
});

// 4. AI Portfolio Summary API (Gemini integration server-side)
app.post('/api/ai/summary', async (req: Request, res: Response) => {
  try {
    const { portfolioId, focus } = req.body || {};
    const activeFocus: 'general' | 'diversification' | 'risk' | 'dividends' =
      focus === 'diversification' || focus === 'risk' || focus === 'dividends' ? focus : 'general';

    const portfolio: Portfolio | null = await db.getPortfolioById(portfolioId || 'p_demo');

    if (!portfolio || portfolio.holdings.length === 0) {
      const emptyByFocus: Record<typeof activeFocus, { summary: string; keyPoints: string[] }> = {
        general: {
          summary: 'Your portfolio currently has no active holdings. Add stocks or ETFs—or load the 4-asset starter portfolio—to generate a live valuation and performance summary.',
          keyPoints: [
            'Total valuation, cost basis, and daily P&L update automatically once positions are added.',
            'Adding at least 2 holdings unlocks correlation, diversification, and MPT optimization analytics.',
            'Use Add Position or Load Starter Portfolio to activate all analytics tabs.'
          ]
        },
        diversification: {
          summary: 'Diversification scoring evaluates single-stock concentration, sector balance, and cross-asset weight distribution once you hold positions.',
          keyPoints: [
            'Combines position weights and sector spread into an intuitive 0–100 diversification score.',
            'Flags single-name weights above 30% or sector concentration above 50%.',
            'Add 2 or more holdings across different sectors to inspect true correlation benefits.'
          ]
        },
        risk: {
          summary: 'Risk Analysis highlights portfolio concentration, sector beta exposure, and drawdown drivers as soon as holdings are present.',
          keyPoints: [
            'Evaluates whether growth/tech exposure or oversized single holdings elevate volatility.',
            'Pairs with the Risk Analytics tab for Sharpe, Sortino, VaR, CVaR, and drawdown curves.',
            'Add holdings or load the starter portfolio to compute your live portfolio risk rating.'
          ]
        },
        dividends: {
          summary: 'Income & Yield estimates your weighted trailing dividend yield and projected annual cash income across all equity and ETF positions.',
          keyPoints: [
            'Aggregates trailing 12-month yields across dividend-paying stocks and index ETFs.',
            'Separates income generators from non-dividend growth holdings.',
            'Record dividend payouts in the Cash Flow Ledger to include income in XIRR returns.'
          ]
        }
      };

      res.json({
        summary: emptyByFocus[activeFocus].summary,
        keyPoints: emptyByFocus[activeFocus].keyPoints,
        diversificationScore: 0,
        riskLevel: 'Low',
        topConcentration: { ticker: 'N/A', percentage: 0 },
        generatedAt: new Date().toLocaleTimeString()
      });
      return;
    }

    // Pre-compute mathematical analytics for deterministic insights
    const holdingsSummary = portfolio.holdings.map((h) => {
      const stockMeta = db.searchStocks ? undefined : undefined;
      void stockMeta;
      return {
        ticker: h.ticker,
        name: h.companyName,
        percentage: h.allocationPercent,
        sector: h.sector,
        value: h.totalValue,
        gainLossPercent: h.totalGainLossPercent
      };
    });

    // Sector breakdown
    const sectorMap: Record<string, number> = {};
    portfolio.holdings.forEach((h) => {
      sectorMap[h.sector] = (sectorMap[h.sector] || 0) + h.allocationPercent;
    });

    const sortedSectors: [string, number][] = Object.entries(sectorMap).sort((a, b) => b[1] - a[1]);
    const topSector: [string, number] = sortedSectors[0] ? sortedSectors[0] : ['Diverse', 0];
    const sortedHoldings = [...portfolio.holdings].sort((a, b) => b.allocationPercent - a.allocationPercent);
    const topHolding = sortedHoldings[0];

    const hhi = portfolio.holdings.reduce((acc, h) => acc + Math.pow(h.allocationPercent, 2), 0);
    const effectiveHoldings = hhi > 0 ? 10000 / hhi : portfolio.holdings.length;

    const techWeight = sectorMap['Technology'] || 0;
    const diversificationScore = Math.max(
      20,
      Math.min(95, Math.round(100 - topHolding.allocationPercent * 1.1 + Object.keys(sectorMap).length * 8))
    );
    const riskLevel = techWeight > 50 || topHolding.allocationPercent > 35 ? 'High' : techWeight > 30 ? 'Moderate' : 'Low';

    // Compute dividend metrics across holdings using live/cached MARKET_STOCKS yields
    const { MARKET_STOCKS } = await import('./server/db.js');
    let weightedDividendYieldPct = 0;
    let estimatedAnnualIncome = 0;
    const dividendHoldings = portfolio.holdings.map((h) => {
      const yld = MARKET_STOCKS[h.ticker]?.dividendYield ?? 0;
      const annualIncome = (h.totalValue * yld) / 100;
      estimatedAnnualIncome += annualIncome;
      if (portfolio.totalValue > 0) {
        weightedDividendYieldPct += (h.totalValue / portfolio.totalValue) * yld;
      }
      return { ticker: h.ticker, yieldPct: yld, annualIncome, weight: h.allocationPercent };
    }).sort((a, b) => b.annualIncome - a.annualIncome);

    // If Gemini API Key exists, generate plain English AI summary with strict 6s timeout
    const geminiClient = getGeminiClient();
    if (geminiClient) {
      try {
        const focusInstructions: Record<typeof activeFocus, string> = {
          general: 'Provide a clear overall portfolio health, value, return, and holdings balance summary.',
          diversification: `Focus specifically on diversification, sector weights (${JSON.stringify(sectorMap)}), HHI concentration (${Math.round(hhi)}), and whether holdings overlap.`,
          risk: `Focus specifically on risk exposure, single-stock concentration (${topHolding.ticker} at ${topHolding.allocationPercent}%), sector risk (${topSector[0]} at ${topSector[1].toFixed(1)}%), and volatility drivers.`,
          dividends: `Focus specifically on dividend income and yield: weighted portfolio dividend yield is ${weightedDividendYieldPct.toFixed(2)}% (~$${estimatedAnnualIncome.toFixed(2)}/year), led by ${dividendHoldings[0]?.ticker || 'top holdings'} (${dividendHoldings[0]?.yieldPct.toFixed(2) ?? '0.00'}% yield).`,
        };

        const promptText = `
You are a senior financial intelligence assistant.
Analyze the following portfolio and summarize it in simple, direct English without financial jargon.

Portfolio Stats:
- Total Value: $${portfolio.totalValue.toLocaleString()}
- Total Return: ${portfolio.totalGainLossPercent >= 0 ? '+' : ''}${portfolio.totalGainLossPercent}% ($${portfolio.totalGainLoss.toLocaleString()})
- Total Holdings: ${portfolio.holdingsCount}
- Top Sector: ${topSector[0]} (${topSector[1].toFixed(1)}% weight)
- Top Holding: ${topHolding.companyName} (${topHolding.ticker}) makes up ${topHolding.allocationPercent}% of the portfolio.
- Sector Breakdown: ${JSON.stringify(sectorMap)}
- Estimated Dividend Yield: ${weightedDividendYieldPct.toFixed(2)}% ($${estimatedAnnualIncome.toFixed(2)}/yr)
- Holdings List: ${JSON.stringify(holdingsSummary)}

Requested Focus (${activeFocus}): ${focusInstructions[activeFocus]}

Requirements:
- Explain everything in simple English suitable for an everyday investor.
- Provide a clear 2-3 sentence overview paragraph tailored strictly to the requested focus.
- Provide 3 concise bullet key points tailored to the requested focus.
- Return output strictly in valid JSON format:
{
  "summary": "Plain English summary narrative...",
  "keyPoints": ["Bullet 1", "Bullet 2", "Bullet 3"]
}
`;

        const response = await Promise.race([
          geminiClient.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: promptText,
            config: {
              responseMimeType: 'application/json'
            }
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Gemini AI summary timeout')), 6000)
          )
        ]);

        const rawText = (response.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
        const parsed = JSON.parse(rawText);

        if (parsed && typeof parsed.summary === 'string' && parsed.summary.trim()) {
          res.json({
            summary: parsed.summary,
            keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.map(String) : [],
            diversificationScore,
            riskLevel,
            topConcentration: { ticker: topHolding.ticker, percentage: topHolding.allocationPercent },
            generatedAt: new Date().toLocaleTimeString()
          });
          return;
        }
      } catch (error) {
        console.warn('Gemini AI summary fallback triggered:', error instanceof Error ? error.message : error);
      }
    }

    // Focus-specific deterministic analytical engine fallback
    let overviewText = '';
    let keyPoints: string[] = [];

    if (activeFocus === 'diversification') {
      overviewText = `Your portfolio spans ${sortedSectors.length} sector${sortedSectors.length === 1 ? '' : 's'} across ${portfolio.holdingsCount} position${portfolio.holdingsCount === 1 ? '' : 's'}, giving an effective diversification breadth of ${effectiveHoldings.toFixed(1)} equally weighted holdings (HHI ${Math.round(hhi).toLocaleString()}). `;
      overviewText += topSector[1] > 45
        ? `${topSector[0]} currently accounts for ${topSector[1].toFixed(1)}% of total capital, so adding uncorrelated sectors such as Healthcare, Financials, or Broad ETFs would improve balance.`
        : `No single sector dominates excessively, with ${topSector[0]} leading at ${topSector[1].toFixed(1)}%.`;
      keyPoints = [
        `Top sector weight: ${topSector[0]} represents ${topSector[1].toFixed(1)}% across ${sortedSectors.length} active sectors.`,
        `Largest single position is ${topHolding.ticker} at ${topHolding.allocationPercent}% (Diversification Score: ${diversificationScore}/100).`,
        `Portfolio concentration HHI stands at ${Math.round(hhi).toLocaleString()} / 10,000 (~${effectiveHoldings.toFixed(1)} effective holdings).`
      ];
    } else if (activeFocus === 'risk') {
      overviewText = `Your current portfolio risk profile is assessed as ${riskLevel}, driven primarily by ${topHolding.ticker} (${topHolding.allocationPercent}% weight) and ${topSector[0]} exposure (${topSector[1].toFixed(1)}%). `;
      overviewText += techWeight > 45
        ? `Because technology equities tend to exhibit higher market beta and larger drawdowns during rate hikes, pairing growth names with lower-beta holdings can smooth swings.`
        : `Position sizing across holdings helps moderate single-stock volatility exposure relative to concentrated single-sector portfolios.`;
      keyPoints = [
        `Risk Level: ${riskLevel} — Technology accounts for ${techWeight.toFixed(1)}% of portfolio value.`,
        `Single-stock concentration: ${topHolding.companyName} (${topHolding.ticker}) holds ${topHolding.allocationPercent}% of total capital.`,
        `Today's portfolio swing is ${portfolio.dailyGainLoss >= 0 ? '+' : ''}$${Math.abs(portfolio.dailyGainLoss).toFixed(2)} (${portfolio.dailyGainLossPercent >= 0 ? '+' : ''}${portfolio.dailyGainLossPercent}%).`
      ];
    } else if (activeFocus === 'dividends') {
      const topPayer = dividendHoldings[0];
      const payersCount = dividendHoldings.filter((d) => d.yieldPct > 0.05).length;
      overviewText = `Your portfolio generates an estimated weighted trailing dividend yield of ${weightedDividendYieldPct.toFixed(2)}%, producing roughly $${estimatedAnnualIncome.toFixed(2)} in projected annual dividend income on $${portfolio.totalValue.toLocaleString()}. `;
      overviewText += topPayer && topPayer.annualIncome > 0
        ? `${topPayer.ticker} is your largest income contributor at ~$${topPayer.annualIncome.toFixed(2)}/year (${topPayer.yieldPct.toFixed(2)}% yield).`
        : `Most of your capital is currently oriented toward capital appreciation rather than high dividend payouts.`;
      keyPoints = [
        `Weighted trailing dividend yield: ${weightedDividendYieldPct.toFixed(2)}% (~$${estimatedAnnualIncome.toFixed(2)} estimated annual income).`,
        `${payersCount} of ${portfolio.holdingsCount} holdings pay meaningful trailing dividends, led by ${topPayer ? `${topPayer.ticker} (${topPayer.yieldPct.toFixed(2)}%)` : 'N/A'}.`,
        `Growth-oriented positions with lower yields prioritize share price appreciation over quarterly cash distributions.`
      ];
    } else {
      overviewText = topHolding.allocationPercent > 30
        ? `Your portfolio is worth $${portfolio.totalValue.toLocaleString()} (${portfolio.totalGainLossPercent >= 0 ? '+' : ''}${portfolio.totalGainLossPercent}% total return), with ${topHolding.companyName} (${topHolding.ticker}) as your largest position at ${topHolding.allocationPercent}%. `
        : `Your portfolio is worth $${portfolio.totalValue.toLocaleString()} (${portfolio.totalGainLossPercent >= 0 ? '+' : ''}${portfolio.totalGainLossPercent}% total return), balanced across ${portfolio.holdingsCount} positions led by ${topHolding.companyName} (${topHolding.allocationPercent}%). `;
      overviewText += topSector[1] > 40
        ? `${topSector[0]} represents ${topSector[1].toFixed(1)}% of total allocation, giving strong growth exposure alongside ${sortedSectors.length} total sectors.`
        : `Your holdings span ${sortedSectors.length} sectors led by ${topSector[0]} (${topSector[1].toFixed(1)}%).`;
      keyPoints = [
        `Total portfolio return: ${portfolio.totalGainLoss >= 0 ? '+' : '-'}$${Math.abs(portfolio.totalGainLoss).toLocaleString()} (${portfolio.totalGainLossPercent >= 0 ? '+' : ''}${portfolio.totalGainLossPercent}%).`,
        `${topHolding.companyName} (${topHolding.ticker}) is your top position at ${topHolding.allocationPercent}% weight.`,
        `${topSector[0]} leads sector allocation at ${topSector[1].toFixed(1)}% across ${portfolio.holdingsCount} holdings.`
      ];
    }

    res.json({
      summary: overviewText,
      keyPoints,
      diversificationScore,
      riskLevel,
      topConcentration: { ticker: topHolding.ticker, percentage: topHolding.allocationPercent },
      generatedAt: new Date().toLocaleTimeString()
    });
  } catch (err) {
    console.error('Error in /api/ai/summary:', err);
    res.status(500).json({ error: 'Unable to generate AI portfolio summary right now.' });
  }
});

// Mount Quantitative Analytics & Research Router
app.use('/api', createQuantRouter());

// -------------------------------------------------------------
// VITE MIDDLEWARE SETUP FOR DEV & PROD
// -------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.endsWith('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled */'
                )
                .replace(
                  'wsTransport.send(data);',
                  '/* HMR send disabled */'
                );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distPath = fs.existsSync(path.join(__dirname, 'index.html'))
      ? __dirname
      : path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portfolio Intelligence Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup encountered an error:', err);
  process.exit(1);
});
