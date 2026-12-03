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
const PORT = 3000;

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
  const { portfolioId, focus } = req.body;
  const portfolio: Portfolio | null = await db.getPortfolioById(portfolioId || 'p_demo');

  if (!portfolio || portfolio.holdings.length === 0) {
    res.json({
      summary: 'Your portfolio is currently empty. Add stocks or ETFs to generate intelligence insights.',
      keyPoints: ['No holdings detected.'],
      diversificationScore: 0,
      riskLevel: 'Low',
      topConcentration: { ticker: 'N/A', percentage: 0 },
      generatedAt: new Date().toLocaleTimeString()
    });
    return;
  }

  // Pre-compute mathematical analytics for deterministic insights
  const holdingsSummary = portfolio.holdings.map((h) => ({
    ticker: h.ticker,
    name: h.companyName,
    percentage: h.allocationPercent,
    sector: h.sector,
    value: h.totalValue,
    gainLossPercent: h.totalGainLossPercent
  }));

  // Sector breakdown
  const sectorMap: Record<string, number> = {};
  portfolio.holdings.forEach((h) => {
    sectorMap[h.sector] = (sectorMap[h.sector] || 0) + h.allocationPercent;
  });

  const sortedSectors: [string, number][] = Object.entries(sectorMap).sort((a, b) => b[1] - a[1]);
  const topSector: [string, number] = sortedSectors[0] ? sortedSectors[0] : ['Diverse', 0];
  const topHolding = [...portfolio.holdings].sort((a, b) => b.allocationPercent - a.allocationPercent)[0];

  const techWeight = sectorMap['Technology'] || 0;
  const diversificationScore = Math.max(20, Math.min(95, Math.round(100 - (topHolding.allocationPercent * 1.1) + (Object.keys(sectorMap).length * 8))));
  const riskLevel = techWeight > 50 || topHolding.allocationPercent > 35 ? 'High' : techWeight > 30 ? 'Moderate' : 'Low';

  // If Gemini API Key exists, generate plain English AI summary
  const geminiClient = getGeminiClient();
  if (geminiClient) {
    try {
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
- Holdings List: ${JSON.stringify(holdingsSummary)}

Focus: ${focus || 'general summary'}

Requirements:
- Explain everything in simple English suitable for a everyday investor.
- Provide a clear 2-3 sentence overview paragraph.
- Provide 3 bullet key points (e.g., "Your portfolio is heavily invested in technology at ${topSector[1].toFixed(1)}%", "${topHolding.companyName} makes up ${topHolding.allocationPercent}% of your portfolio", "Your dividend yield is balanced with growth exposure").
- Be objective, encouraging, and clear.
- Return output strictly in standard JSON format:
{
  "summary": "Plain English summary narrative...",
  "keyPoints": ["Bullet 1", "Bullet 2", "Bullet 3"]
}
`;

      const response = await geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptText,
        config: {
          responseMimeType: 'application/json'
        }
      });

      const text = response.text || '';
      const parsed = JSON.parse(text);

      res.json({
        summary: parsed.summary,
        keyPoints: parsed.keyPoints || [],
        diversificationScore,
        riskLevel,
        topConcentration: { ticker: topHolding.ticker, percentage: topHolding.allocationPercent },
        generatedAt: new Date().toLocaleTimeString()
      });
      return;
    } catch (error) {
      console.error('Gemini AI call error, falling back to smart analytical engine:', error);
    }
  }

  // Smart fallback narrative engine in plain English if Gemini key is not set
  let overviewText = '';
  if (topHolding.allocationPercent > 30) {
    overviewText = `${topHolding.companyName} (${topHolding.ticker}) makes up ${topHolding.allocationPercent}% of your total portfolio, creating high concentration. `;
  } else {
    overviewText = `Your portfolio is well balanced with your largest holding being ${topHolding.companyName} at ${topHolding.allocationPercent}%. `;
  }

  if (topSector[1] > 40) {
    overviewText += `Your investments are heavily concentrated in ${topSector[0]} (${topSector[1].toFixed(1)}% weight). Consider expanding into other non-correlated sectors for greater stability.`;
  } else {
    overviewText += `Your investments are diversified across ${sortedSectors.length} different sectors, led by ${topSector[0]}.`;
  }

  const keyPoints = [
    `Your portfolio is heavily invested in ${topSector[0].toLowerCase()} (${topSector[1].toFixed(1)}% total allocation).`,
    `${topHolding.companyName} (${topHolding.ticker}) makes up ${topHolding.allocationPercent}% of your portfolio.`,
    portfolio.totalGainLossPercent >= 0
      ? `Your portfolio has gained +${portfolio.totalGainLossPercent}% overall since purchase.`
      : `Your portfolio is down ${portfolio.totalGainLossPercent}% relative to initial purchase costs.`
  ];

  res.json({
    summary: overviewText,
    keyPoints,
    diversificationScore,
    riskLevel,
    topConcentration: { ticker: topHolding.ticker, percentage: topHolding.allocationPercent },
    generatedAt: new Date().toLocaleTimeString()
  });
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
