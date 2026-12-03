import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

let authToken = '';
let portfolioId = '';
let createdHoldingId = '';

test('GET /api/health returns service status ok', async () => {
  const res = await fetch(`${BASE_URL}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
});

test('GET /api/openapi.json and /api/docs serve API specification', async () => {
  const specRes = await fetch(`${BASE_URL}/api/openapi.json`);
  assert.equal(specRes.status, 200);
  const spec = await specRes.json();
  assert.equal(spec.openapi, '3.0.3');
  assert.ok(spec.paths['/quant/performance']);
  assert.ok(spec.paths['/quant/monte-carlo']);

  const docsRes = await fetch(`${BASE_URL}/api/docs`);
  assert.equal(docsRes.status, 200);
  const html = await docsRes.text();
  assert.match(html, /SwaggerUIBundle/);
});

test('Unauthenticated access to protected quantitative route returns 401', async () => {
  const res = await fetch(`${BASE_URL}/api/quant/performance?portfolioId=p_demo`);
  assert.equal(res.status, 401);
});

test('Sign up / authenticate isolated user, add holdings, record transactions & run quantitative endpoints', async () => {
  const uniqueEmail = `quant_test_${Date.now()}@example.com`;
  const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Quant Validator',
      email: uniqueEmail,
      password: 'TestPassword123!',
    }),
  });
  assert.equal(signupRes.status, 200);
  const signupData = await signupRes.json();
  authToken = signupData.token;
  assert.ok(authToken.startsWith('token_'));

  // Cross-account isolation check: cannot read p_demo
  const forbiddenRes = await fetch(`${BASE_URL}/api/quant/performance?portfolioId=p_demo`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(forbiddenRes.status, 403);

  // Fetch own portfolio
  const portsRes = await fetch(`${BASE_URL}/api/portfolios`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(portsRes.status, 200);
  const ports = await portsRes.json();
  assert.ok(ports.length >= 1);
  portfolioId = ports[0].id;

  // Add AAPL & SPY holdings
  const add1 = await fetch(`${BASE_URL}/api/portfolios/${portfolioId}/holdings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ ticker: 'AAPL', shares: 10, purchasePrice: 180 }),
  });
  assert.equal(add1.status, 200);

  const add2 = await fetch(`${BASE_URL}/api/portfolios/${portfolioId}/holdings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ ticker: 'SPY', shares: 5, purchasePrice: 450 }),
  });
  assert.equal(add2.status, 200);
  const portUpdated = await add2.json();
  createdHoldingId = portUpdated.holdings[0].id;
  assert.equal(portUpdated.holdings.length, 2);

  // Record Deposit transaction + validation error test
  const badTx = await fetch(`${BASE_URL}/api/portfolios/${portfolioId}/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ type: 'INVALID_TYPE', date: '2025-01-10', amount: 500 }),
  });
  assert.equal(badTx.status, 400);

  const goodTx = await fetch(`${BASE_URL}/api/portfolios/${portfolioId}/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ type: 'DEPOSIT', date: '2025-01-10', amount: 4050, note: 'Initial funding' }),
  });
  assert.equal(goodTx.status, 201);

  // Performance Analytics
  const perfRes = await fetch(`${BASE_URL}/api/quant/performance?portfolioId=${portfolioId}&period=6M`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(perfRes.status, 200);
  const perf = await perfRes.json();
  assert.ok(perf.summary.totalValue > 0);
  assert.ok(perf.summary.hhi > 0);

  // Risk Analytics
  const riskRes = await fetch(`${BASE_URL}/api/quant/risk?portfolioId=${portfolioId}&period=6M&benchmark=SPY&confidence=0.95`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(riskRes.status, 200);
  const risk = await riskRes.json();
  assert.ok(typeof risk.metrics.annualizedVolatilityPct === 'number');
  assert.ok(typeof risk.metrics.historicalVarPct === 'number');

  // Diversification
  const divRes = await fetch(`${BASE_URL}/api/quant/diversification?portfolioId=${portfolioId}&period=6M`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(divRes.status, 200);
  const divData = await divRes.json();
  assert.equal(divData.correlationMatrix.length, 2);

  // MPT Optimization
  const optRes = await fetch(`${BASE_URL}/api/quant/optimize?portfolioId=${portfolioId}&period=1Y&maxWeight=60`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(optRes.status, 200);
  const optData = await optRes.json();
  assert.ok(optData.efficientFrontier.length > 0);

  // Monte Carlo (validation + valid execution)
  const badMc = await fetch(`${BASE_URL}/api/quant/monte-carlo`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ portfolioId, simulations: 999999 }),
  });
  assert.equal(badMc.status, 400);

  const mcRes = await fetch(`${BASE_URL}/api/quant/monte-carlo`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({
      portfolioId,
      initialValue: 10000,
      horizonYears: 5,
      simulations: 1000,
      monthlyContribution: 100,
      seed: 42,
    }),
  });
  assert.equal(mcRes.status, 200);
  const mcData = await mcRes.json();
  assert.ok(mcData.summary.medianTerminalValue > 0);

  // Scenario Analysis
  const scenRes = await fetch(`${BASE_URL}/api/quant/scenario`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({
      portfolioId,
      scenarioType: 'preset',
      presetId: 'broad_market_drop',
    }),
  });
  assert.equal(scenRes.status, 200);
  const scenData = await scenRes.json();
  assert.ok(scenData.holdingsImpact.length === 2);

  // Clean up created holding check
  assert.ok(createdHoldingId);
});

test('GET /api/research/fundamentals returns audited SEC EDGAR + Yahoo valuation fields cleanly', async () => {
  const res = await fetch(`${BASE_URL}/api/research/fundamentals?tickers=AAPL`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.fundamentals.length, 1);
  assert.equal(data.fundamentals[0].ticker, 'AAPL');
  assert.ok(data.fundamentals[0].price > 0);
  assert.equal(data.fundamentals[0].forwardPE, null); // must not fabricate forward estimates
  assert.ok(data.fundamentals[0].unavailableNotes.forwardPE);
});

test('Failed login attempts track count and unlock password reset after 2 failures', async () => {
  const email = `quant_test_reset_${Date.now()}@example.com`;
  const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Reset Flow Tester',
      email,
      password: 'InitialPassword123',
    }),
  });
  assert.equal(signupRes.status, 200);

  // Attempt 1 with wrong password
  const fail1Res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password: 'WrongPassword1' }),
  });
  assert.equal(fail1Res.status, 401);
  const fail1 = await fail1Res.json();
  assert.equal(fail1.failedAttempts, 1);
  assert.equal(fail1.canResetPassword, false);

  // Attempt 2 with wrong password
  const fail2Res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password: 'WrongPassword2' }),
  });
  assert.equal(fail2Res.status, 401);
  const fail2 = await fail2Res.json();
  assert.equal(fail2.failedAttempts, 2);
  assert.equal(fail2.canResetPassword, true);

  // Reset password
  const resetRes = await fetch(`${BASE_URL}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, newPassword: 'UpdatedPassword456' }),
  });
  assert.equal(resetRes.status, 200);
  const resetData = await resetRes.json();
  assert.ok(resetData.token.startsWith('token_'));

  // Old password no longer works
  const oldPassRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password: 'InitialPassword123' }),
  });
  assert.equal(oldPassRes.status, 401);
  const oldPassBody = await oldPassRes.json();
  assert.equal(oldPassBody.failedAttempts, 1);

  // New password works cleanly
  const newPassRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password: 'UpdatedPassword456' }),
  });
  assert.equal(newPassRes.status, 200);
});
