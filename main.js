// GenAI Finance course, starter scaffold & Portfolio Technical Dashboard + Allocation, Thesis, Disclosure, and Refresh.
import * as d3 from 'd3';
import { holdingsData } from './holdings.js';

const form = document.getElementById('ticker-form');
const results = document.getElementById('results');

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const ticker = document.getElementById('ticker').value.trim().toUpperCase();
  const twelveDataKey = document.getElementById('twelvedata-key').value.trim();
  const openRouterKey = document.getElementById('openrouter-key').value.trim();

  results.innerHTML = '<p><span class="loading-pulse"></span>Loading...</p>';

  try {
    const priceData = await fetchPriceData(ticker, twelveDataKey);
    const note = await getResearchNote(ticker, priceData, openRouterKey);
    renderResults(ticker, priceData, note);
  } catch (err) {
    results.innerHTML = `<p class="error">Something went wrong: ${err.message}</p>`;
  }
});

// Twelve Data daily price history.
async function fetchPriceData(ticker, apiKey) {
  const url = `https://api.twelvedata.com/time_series?symbol=${ticker}&interval=1day&outputsize=250&apikey=${apiKey}`;
  const response = await fetch(url);

  const body = await response.text();
  let raw;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new Error(`(HTTP ${response.status}) ${body.trim() || 'Price fetch failed'}`);
  }

  if (raw && raw.status === 'error') {
    throw new Error(`(HTTP ${response.status || raw.code || 400}) ${raw.message || 'Price fetch failed'}`);
  }
  if (!response.ok) {
    throw new Error(`(HTTP ${response.status}) Price fetch failed`);
  }

  const values = raw.values ?? [];
  if (!values.length) throw new Error(`No price data returned for ${ticker}`);

  return values
    .map((b) => ({
      date: b.datetime,
      open: Number(b.open),
      high: Number(b.high),
      low: Number(b.low),
      close: Number(b.close),
      volume: Number(b.volume)
    }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

// OpenRouter call for single ticker research note.
async function getResearchNote(ticker, priceData, apiKey) {
  const first = priceData[0];
  const latest = priceData[priceData.length - 1];
  const pctChange = ((latest.close - first.close) / first.close) * 100;

  const summary =
    `${ticker} daily closes from ${first.date} to ${latest.date}: ` +
    `start $${first.close.toFixed(2)}, latest $${latest.close.toFixed(2)}, ` +
    `change ${pctChange.toFixed(1)}% over ${priceData.length} trading days.`;

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'anthropic/claude-sonnet-5',
      max_tokens: 2000,
      reasoning: { enabled: false },
      messages: [
        { role: 'system', content: 'You are a financial research assistant. Be concise and factual.' },
        { role: 'user', content: `${summary}\n\nWrite a one paragraph research note for ${ticker} based on this recent price action.` }
      ]
    })
  });
  if (!response.ok) throw new Error(`OpenRouter call failed. ${await readOpenRouterError(response)}`);
  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? 'No response.';
}

async function readOpenRouterError(response) {
  let message = '';
  try {
    const body = await response.json();
    const err = body.error ?? body;
    message = err.message || '';
    const provider = err.metadata?.provider_name;
    const raw = err.metadata?.raw;
    if (provider) message += ` [provider: ${provider}]`;
    if (raw) message += ` ${typeof raw === 'string' ? raw : JSON.stringify(raw)}`;
  } catch {}
  const hint = {
    401: 'Your API key looks invalid or missing',
    402: 'This model is paid and your OpenRouter account is out of credits',
    429: 'Rate limited, wait a moment and try again'
  }[response.status];
  return [`(HTTP ${response.status})`, hint, message].filter(Boolean).join(' ');
}

function renderResults(ticker, priceData, note) {
  const latest = priceData[priceData.length - 1];

  results.innerHTML = `
    <h2>${ticker}</h2>
    <p class="price">Latest close (${latest.date}): $${latest.close.toFixed(2)}</p>
    <p class="note">${note}</p>
  `;
}

// ==========================================
// Portfolio Technical Indicators & Dashboard
// ==========================================

function calculateSMA(data, period) {
  const result = new Array(data.length).fill(null);
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i];
    if (i >= period) {
      sum -= data[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }
  return result;
}

function calculateEMA(data, period) {
  const result = new Array(data.length).fill(null);
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period && i < data.length; i++) {
    sum += data[i];
  }
  if (data.length >= period) {
    let prevEMA = sum / period;
    result[period - 1] = prevEMA;
    for (let i = period; i < data.length; i++) {
      prevEMA = (data[i] * k) + (prevEMA * (1 - k));
      result[i] = prevEMA;
    }
  }
  return result;
}

function calculateMACD(data, fastPeriod, slowPeriod, signalPeriod) {
  const fastEMA = calculateEMA(data, fastPeriod);
  const slowEMA = calculateEMA(data, slowPeriod);
  const macdLine = new Array(data.length).fill(null);
  
  for (let i = 0; i < data.length; i++) {
    if (fastEMA[i] !== null && slowEMA[i] !== null) {
      macdLine[i] = fastEMA[i] - slowEMA[i];
    }
  }

  const validMacdSubset = macdLine.filter(v => v !== null);
  const signalEMA = calculateEMA(validMacdSubset, signalPeriod);
  
  const signalLine = new Array(data.length).fill(null);
  let signalIdx = 0;
  for (let i = 0; i < data.length; i++) {
    if (macdLine[i] !== null) {
      signalLine[i] = signalEMA[signalIdx];
      signalIdx++;
    }
  }

  return { macd: macdLine, signal: signalLine };
}

function calculateRSI(data, period) {
  const result = new Array(data.length).fill(null);
  if (data.length <= period) return result;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = data[i] - data[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  result[period] = 100 - (100 / (1 + rs));

  for (let i = period + 1; i < data.length; i++) {
    const diff = data[i] - data[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;

    avgGain = ((avgGain * (period - 1)) + gain) / period;
    avgLoss = ((avgLoss * (period - 1)) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else {
      rs = avgGain / avgLoss;
      result[i] = 100 - (100 / (1 + rs));
    }
  }

  return result;
}

function calculateIndicators(values) {
  const closes = values.map(v => v.close);
  const L = closes.length;

  const sma50 = calculateSMA(closes, 50);
  const sma200 = calculateSMA(closes, 200);
  const macdData = calculateMACD(closes, 12, 26, 9);
  const rsiData = calculateRSI(closes, 14);

  // Apply 1-day lag: use previous day's close / indicators (index L - 2)
  const lagIdx = L >= 2 ? L - 2 : L - 1;

  const prevSma50 = sma50[lagIdx];
  const prevSma200 = sma200[lagIdx];
  const prevMacd = macdData.macd[lagIdx];
  const prevSignalLine = macdData.signal[lagIdx];
  const prevRsi = rsiData[lagIdx];

  let signal = 'NEUTRAL';
  if (prevMacd !== null && prevSignalLine !== null && prevSma50 !== null && prevSma200 !== null) {
    if (prevMacd > prevSignalLine && prevSma50 > prevSma200) {
      signal = 'BULLISH';
    } else if (prevMacd < prevSignalLine && prevSma50 < prevSma200) {
      signal = 'BEARISH';
    }
  }

  let rsiFlag = 'Normal';
  if (prevRsi !== null) {
    if (prevRsi > 70) rsiFlag = 'Overbought (>70)';
    else if (prevRsi < 30) rsiFlag = 'Oversold (<30)';
  }

  return {
    signal,
    rsi: prevRsi !== null ? prevRsi.toFixed(1) : '—',
    rsiFlag
  };
}

const tabSingle = document.getElementById('tab-single');
const tabPortfolio = document.getElementById('tab-portfolio');
const viewSingle = document.getElementById('view-single');
const viewPortfolio = document.getElementById('view-portfolio');

tabSingle.addEventListener('click', () => {
  tabSingle.classList.add('active');
  tabPortfolio.classList.remove('active');
  viewSingle.style.display = 'block';
  viewPortfolio.style.display = 'none';
});

let portfolioCache = null;

tabPortfolio.addEventListener('click', async () => {
  tabPortfolio.classList.add('active');
  tabSingle.classList.remove('active');
  viewPortfolio.style.display = 'block';
  viewSingle.style.display = 'none';

  const portfolioResults = document.getElementById('portfolio-results');
  if (portfolioCache) {
    renderPortfolioView(portfolioCache);
  } else {
    portfolioResults.innerHTML = '<p class="placeholder">Click "Fetch Signals & Prices" to load portfolio technical analysis & charts.</p>';
    document.getElementById('portfolio-charts-panel').style.display = 'none';
    document.getElementById('portfolio-backtest-panel').style.display = 'none';
  }
});

const tdKeySingle = document.getElementById('twelvedata-key');
const tdKeyPortfolio = document.getElementById('portfolio-td-key');
const orKeySingle = document.getElementById('openrouter-key');
const orKeyPortfolio = document.getElementById('portfolio-or-key');

if (tdKeySingle && tdKeyPortfolio) {
  tdKeySingle.addEventListener('input', () => { tdKeyPortfolio.value = tdKeySingle.value; });
  tdKeyPortfolio.addEventListener('input', () => { tdKeySingle.value = tdKeyPortfolio.value; });
}
if (orKeySingle && orKeyPortfolio) {
  orKeySingle.addEventListener('input', () => { orKeyPortfolio.value = orKeySingle.value; });
  orKeyPortfolio.addEventListener('input', () => { orKeySingle.value = orKeyPortfolio.value; });
}

document.getElementById('fetch-portfolio-btn').addEventListener('click', async () => {
  const apiKey = (tdKeyPortfolio ? tdKeyPortfolio.value.trim() : '') || (tdKeySingle ? tdKeySingle.value.trim() : '');
  const portfolioResults = document.getElementById('portfolio-results');
  const chartsPanel = document.getElementById('portfolio-charts-panel');

  if (!apiKey) {
    portfolioResults.innerHTML = `<p class="error">Please enter your Twelve Data API key.</p>`;
    return;
  }

  portfolioCache = null;
  chartsPanel.style.display = 'none';
  document.getElementById('portfolio-backtest-panel').style.display = 'none';
  portfolioResults.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Initializing portfolio holdings...</p>`;

  try {
    const holdings = holdingsData;
    const enrichedHoldings = [];

    // Group into 8, 8, 2 to respect 8 req/min limit
    const groups = [
      holdings.slice(0, 8),
      holdings.slice(8, 16),
      holdings.slice(16, 18)
    ];

    let completedCount = 0;

    for (let g = 0; g < groups.length; g++) {
      const group = groups[g];

      if (g > 0) {
        portfolioResults.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Rate limit protection: waiting 62 seconds before next batch (${completedCount} of 18 loaded)...</p>`;
        await new Promise(r => setTimeout(r, 62000));
      }

      portfolioResults.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Loading signals: ${completedCount} of 18...</p>`;

      const promises = group.map(async (h) => {
        try {
          const url = `https://api.twelvedata.com/time_series?symbol=${h.ticker}&interval=1day&outputsize=250&apikey=${apiKey}`;
          const response = await fetch(url);
          const text = await response.text();
          let raw;
          try {
            raw = JSON.parse(text);
          } catch {
            throw new Error(`Invalid JSON for ${h.ticker}`);
          }

          if (raw && raw.status === 'error') {
            throw new Error(raw.message || 'API error');
          }
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          const values = (raw.values ?? []).map(b => ({
            date: b.datetime,
            close: Number(b.close)
          })).sort((a, b) => (a.date < b.date ? -1 : 1));

          if (values.length < 50) {
            throw new Error('Insufficient history');
          }

          const indicators = calculateIndicators(values);
          const latestVal = values[values.length - 1];
          const prevVal = values.length >= 2 ? values[values.length - 2] : latestVal;
          const dailyChangePct = prevVal.close !== 0 ? ((latestVal.close - prevVal.close) / prevVal.close) * 100 : 0;

          completedCount++;
          portfolioResults.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Loading signals: ${completedCount} of 18...</p>`;

          return {
            ...h,
            price: latestVal.close,
            dailyChange: dailyChangePct,
            values: values,
            ...indicators
          };
        } catch (err) {
          completedCount++;
          portfolioResults.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Loading signals: ${completedCount} of 18...</p>`;
          return {
            ...h,
            price: null,
            dailyChange: null,
            signal: 'NEUTRAL',
            rsi: '—',
            rsiFlag: 'Error: ' + err.message
          };
        }
      });

      const groupResults = await Promise.all(promises);
      enrichedHoldings.push(...groupResults);
    }

    portfolioCache = enrichedHoldings;

    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    document.getElementById('last-refresh-time').textContent = `Last Refreshed: ${nowStr}`;

    renderPortfolioView(portfolioCache);
  } catch (err) {
    portfolioResults.innerHTML = `<p class="error">Something went wrong: ${err.message}</p>`;
  }
});

// ==========================================
// Refresh Prices (Fast Quote Batch)
// ==========================================

async function refreshPrices() {
  const apiKey = (tdKeyPortfolio ? tdKeyPortfolio.value.trim() : '') || (tdKeySingle ? tdKeySingle.value.trim() : '');
  const portfolioResults = document.getElementById('portfolio-results');

  if (!apiKey) {
    portfolioResults.innerHTML = `<p class="error">Please enter your Twelve Data API key to refresh prices.</p>`;
    return;
  }

  if (!portfolioCache || portfolioCache.length === 0) {
    portfolioResults.innerHTML = `<p class="error">Please fetch full technical signals and prices first.</p>`;
    return;
  }

  portfolioResults.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Refreshing live quotes...</p>`;

  try {
    const tickers1 = portfolioCache.slice(0, 9).map(h => h.ticker).join(',');
    const tickers2 = portfolioCache.slice(9, 18).map(h => h.ticker).join(',');

    const fetchBatch = async (symbols) => {
      const url = `https://api.twelvedata.com/quote?symbol=${symbols}&apikey=${apiKey}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.code && data.status === 'error') {
        throw new Error(data.message || 'Quote fetch error');
      }
      return data;
    };

    const batch1 = await fetchBatch(tickers1);
    await new Promise(r => setTimeout(r, 600));
    const batch2 = await fetchBatch(tickers2);

    const quoteMap = {};
    const processBatchResult = (data) => {
      if (data.symbol) {
        quoteMap[data.symbol] = data;
      } else {
        Object.keys(data).forEach(sym => {
          quoteMap[sym] = data[sym];
        });
      }
    };

    processBatchResult(batch1);
    processBatchResult(batch2);

    portfolioCache = portfolioCache.map(h => {
      const q = quoteMap[h.ticker];
      if (q && q.close) {
        return {
          ...h,
          price: Number(q.close),
          dailyChange: q.percent_change !== undefined ? Number(q.percent_change) : h.dailyChange
        };
      }
      return h;
    });

    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    document.getElementById('last-refresh-time').textContent = `Last Refreshed: ${nowStr}`;

    renderPortfolioView(portfolioCache);
  } catch (err) {
    portfolioResults.innerHTML = `<p class="error">Failed to refresh prices: ${err.message}</p>`;
  }
}

document.getElementById('refresh-prices-btn').addEventListener('click', refreshPrices);

// ==========================================
// Executive Commentary Generation
// ==========================================

document.getElementById('generate-commentary-btn').addEventListener('click', async () => {
  const openRouterKey = (orKeyPortfolio ? orKeyPortfolio.value.trim() : '') || (orKeySingle ? orKeySingle.value.trim() : '');
  const commentaryPanel = document.getElementById('portfolio-commentary-panel');
  const commentaryContent = document.getElementById('commentary-content');

  if (!openRouterKey) {
    commentaryPanel.style.display = 'block';
    commentaryContent.innerHTML = `<p class="error">Please enter your OpenRouter API key.</p>`;
    return;
  }

  if (!portfolioCache || portfolioCache.length === 0) {
    commentaryPanel.style.display = 'block';
    commentaryContent.innerHTML = `<p class="error">Please fetch portfolio prices and technical signals first.</p>`;
    return;
  }

  commentaryPanel.style.display = 'block';
  commentaryContent.innerHTML = `<p class="placeholder"><span class="loading-pulse"></span>Generating executive commentary via OpenRouter...</p>`;

  const summary = computeSummary(portfolioCache);
  const payloadData = {
    portfolio_value: "$1,000,000",
    total_holdings: portfolioCache.length,
    summary_metrics: summary,
    holdings: portfolioCache.map(h => ({
      ticker: h.ticker,
      name: h.name,
      weight: h.weight,
      position_value: (h.weight / 100) * 1000000,
      tier: h.tier,
      price: h.price,
      daily_change_pct: h.dailyChange,
      signal: h.signal,
      rsi: h.rsi,
      rsi_flag: h.rsiFlag
    }))
  };

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openRouterKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'anthropic/claude-sonnet-5',
        max_tokens: 2500,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'executive_commentary',
            strict: true,
            schema: {
              type: 'object',
              properties: {
                summary: { type: 'string' },
                signal_interpretation: { type: 'string' },
                key_risks: {
                  type: 'array',
                  items: { type: 'string' },
                  minItems: 3,
                  maxItems: 3
                },
                outlook: { type: 'string' }
              },
              required: ['summary', 'signal_interpretation', 'key_risks', 'outlook'],
              additionalProperties: false
            }
          }
        },
        provider: {
          require_parameters: true
        },
        messages: [
          {
            role: 'system',
            content: `CONTEXT: You are analysing a $1,000,000 concentrated equity portfolio of 18 global telecom and digital infrastructure companies. The investment thesis is that AI-driven data centre demand and network consolidation are repricing capital-intensive incumbents that the market still values on legacy assumptions.\nOBJECTIVE: Write an executive commentary for an investment committee deciding whether to approve this allocation.\nSTYLE: Institutional research note. Specific and quantitative. No hedging filler.\nTONE: Measured and professional. State weaknesses plainly.\nAUDIENCE: Senior investment committee members with limited time.\nRESPONSE: Return only JSON matching the schema.`
          },
          {
            role: 'user',
            content: `Portfolio Data & Signals:\n${JSON.stringify(payloadData, null, 2)}`
          }
        ]
      })
    });

    if (!response.ok) {
      throw new Error(`OpenRouter call failed. ${await readOpenRouterError(response)}`);
    }

    const data = await response.json();
    const contentStr = data.choices?.[0]?.message?.content;
    if (!contentStr) throw new Error('No response content from OpenRouter.');

    const commentary = JSON.parse(contentStr);

    let risksHTML = '';
    if (Array.isArray(commentary.key_risks)) {
      risksHTML = '<ul>' + commentary.key_risks.map(r => `<li>${r}</li>`).join('') + '</ul>';
    }

    commentaryContent.innerHTML = `
      <div class="commentary-card">
        <div class="commentary-section">
          <h5>Portfolio Summary</h5>
          <p>${commentary.summary}</p>
        </div>
        <div class="commentary-section">
          <h5>Signal Interpretation</h5>
          <p>${commentary.signal_interpretation}</p>
        </div>
        <div class="commentary-section">
          <h5>Key Risks</h5>
          ${risksHTML}
        </div>
        <div class="commentary-section">
          <h5>Investment Outlook</h5>
          <p>${commentary.outlook}</p>
        </div>
      </div>
    `;
  } catch (err) {
    commentaryContent.innerHTML = `<p class="error">Something went wrong: ${err.message}</p>`;
  }
});

function computeSummary(holdings) {
  let counts = { BULLISH: 0, NEUTRAL: 0, BEARISH: 0 };
  let weighted = { BULLISH: 0, NEUTRAL: 0, BEARISH: 0 };
  let overboughtCount = 0;
  let oversoldCount = 0;
  let totalWeight = 0;

  holdings.forEach(h => {
    totalWeight += h.weight;
    const sig = h.signal || 'NEUTRAL';
    if (counts[sig] !== undefined) {
      counts[sig]++;
      weighted[sig] += h.weight;
    }
    if (h.rsiFlag && h.rsiFlag.includes('Overbought')) overboughtCount++;
    if (h.rsiFlag && h.rsiFlag.includes('Oversold')) oversoldCount++;
  });

  const weightedPct = {
    BULLISH: totalWeight ? ((weighted.BULLISH / totalWeight) * 100).toFixed(1) : 0,
    NEUTRAL: totalWeight ? ((weighted.NEUTRAL / totalWeight) * 100).toFixed(1) : 0,
    BEARISH: totalWeight ? ((weighted.BEARISH / totalWeight) * 100).toFixed(1) : 0,
  };

  return {
    counts,
    weightedPct,
    overboughtCount,
    oversoldCount,
    totalWeight
  };
}

function formatCurrency(val) {
  return Number(val).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

function renderPortfolioView(holdings) {
  const portfolioResults = document.getElementById('portfolio-results');
  const chartsPanel = document.getElementById('portfolio-charts-panel');
  const backtestPanel = document.getElementById('portfolio-backtest-panel');
  chartsPanel.style.display = 'block';
  backtestPanel.style.display = 'block';

  renderCharts(holdings);

  const backtestResult = runBacktest(holdings);
  if (backtestResult) {
    renderBacktestChart(backtestResult);
  }

  const summary = computeSummary(holdings);

  let rowsHTML = '';
  holdings.forEach((h, idx) => {
    const priceStr = h.price !== null ? `$${Number(h.price).toFixed(2)}` : '—';
    const positionValue = (h.weight / 100) * 1000000;
    const posValStr = formatCurrency(positionValue);
    const changeStr = h.dailyChange !== null ? `${h.dailyChange > 0 ? '+' : ''}${h.dailyChange.toFixed(2)}%` : '—';
    const changeClass = h.dailyChange > 0 ? 'text-green' : h.dailyChange < 0 ? 'text-red' : '';

    let badgeClass = 'badge-neutral';
    if (h.signal === 'BULLISH') badgeClass = 'badge-bullish';
    else if (h.signal === 'BEARISH') badgeClass = 'badge-bearish';

    rowsHTML += `
      <tr style="--row-index: ${idx};">
        <td><strong>${h.ticker}</strong></td>
        <td>${h.name}</td>
        <td>${h.weight}%</td>
        <td>${posValStr}</td>
        <td>${priceStr}</td>
        <td class="${changeClass}">${changeStr}</td>
        <td><span class="badge ${badgeClass}">${h.signal}</span></td>
        <td>${h.rsi}</td>
        <td>${h.rsiFlag}</td>
      </tr>
    `;
  });

  portfolioResults.innerHTML = `
    <div class="portfolio-summary-panel">
      <h3>Portfolio Technical Summary <span class="lag-note">(1-Day Lag Applied to Signals)</span></h3>
      <div class="summary-grid">
        <div class="summary-card">
          <h4>Signal Breakdown</h4>
          <p>🟢 Bullish: <strong>${summary.counts.BULLISH}</strong> (${summary.weightedPct.BULLISH}% wt)</p>
          <p>⚪ Neutral: <strong>${summary.counts.NEUTRAL}</strong> (${summary.weightedPct.NEUTRAL}% wt)</p>
          <p>🔴 Bearish: <strong>${summary.counts.BEARISH}</strong> (${summary.weightedPct.BEARISH}% wt)</p>
        </div>
        <div class="summary-card">
          <h4>RSI Extremes (14)</h4>
          <p>Overbought (>70): <strong>${summary.overboughtCount}</strong></p>
          <p>Oversold (<30): <strong>${summary.oversoldCount}</strong></p>
        </div>
      </div>
    </div>

    <h2>Portfolio Holdings Technicals & Position Sizing</h2>
    <div class="table-wrapper">
      <table class="portfolio-table">
        <thead>
          <tr>
            <th>Ticker</th>
            <th>Name</th>
            <th>Weight %</th>
            <th>Position Value</th>
            <th>Current Price</th>
            <th>Daily Change %</th>
            <th>Signal</th>
            <th>RSI</th>
            <th>RSI Flag</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHTML}
        </tbody>
      </table>
    </div>
    <div class="portfolio-summary">
      <p><strong>Total Portfolio Value:</strong> $1,000,000 USD (${summary.totalWeight}% Allocation)</p>
    </div>
  `;
}

// ==========================================
// D3 Charts Rendering (Restyled to Palette)
// ==========================================

function renderCharts(holdings) {
  const donutContainer = document.getElementById('donut-chart-container');
  const barContainer = document.getElementById('bar-chart-container');
  
  donutContainer.innerHTML = '';
  barContainer.innerHTML = '';

  // 1. Donut Chart (Holdings Weights)
  const width = 280;
  const height = 260;
  const radius = Math.min(width, height) / 2 - 15;

  const svgDonut = d3.select(donutContainer)
    .append('svg')
    .attr('width', width)
    .attr('height', height)
    .append('g')
    .attr('transform', `translate(${width / 2}, ${height / 2})`);

  const color = d3.scaleOrdinal(['#D46A92', '#6B2D4F', '#9A6B2C', '#5C9E7A', '#C25A6B', '#B07D96', '#E29578', '#83C5BE']);

  const pie = d3.pie()
    .value(d => d.weight)
    .sort(null);

  const arc = d3.arc()
    .innerRadius(radius * 0.55)
    .outerRadius(radius);

  const arcHover = d3.arc()
    .innerRadius(radius * 0.55)
    .outerRadius(radius + 6);

  const dataReady = pie(holdings);

  const path = svgDonut.selectAll('allSlices')
    .data(dataReady)
    .enter()
    .append('path')
    .attr('d', arc)
    .attr('fill', (d, i) => color(i))
    .attr('stroke', 'rgba(255,255,255,0.8)')
    .style('stroke-width', '2px')
    .style('cursor', 'pointer');

  path.on('mouseover', function(event, d) {
      d3.select(this).transition().duration(200).attr('d', arcHover);
    })
    .on('mouseout', function(event, d) {
      d3.select(this).transition().duration(200).attr('d', arc);
    })
    .append('title')
    .text(d => `${d.data.ticker} (${d.data.name}): ${d.data.weight}% ($${((d.data.weight/100)*1000000).toLocaleString()})`);

  svgDonut.append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '-0.2em')
    .style('font-size', '13px')
    .style('font-family', 'Inter, sans-serif')
    .style('font-weight', '700')
    .style('fill', '#6B2D4F')
    .text('18 Holdings');

  svgDonut.append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '1.2em')
    .style('font-size', '11px')
    .style('font-family', 'Inter, sans-serif')
    .style('fill', '#7A6B70')
    .text('$1,000,000 Mandate');

  // 2. Horizontal Bar Chart (Sector Breakdown)
  const sectorMapping = {
    VZ: 'Mobile & Fixed Telecom',
    T: 'Mobile & Fixed Telecom',
    TMUS: 'Mobile & Fixed Telecom',
    DTEGY: 'Mobile & Fixed Telecom',
    ORAN: 'Mobile & Fixed Telecom',
    TEF: 'Mobile & Fixed Telecom',
    VOD: 'Mobile & Fixed Telecom',
    LBTYA: 'Mobile & Fixed Telecom',
    EQIX: 'Digital Infrastructure & Towers',
    DLR: 'Digital Infrastructure & Towers',
    AMT: 'Digital Infrastructure & Towers',
    CCI: 'Digital Infrastructure & Towers',
    SBAC: 'Digital Infrastructure & Towers',
    IRM: 'Digital Infrastructure & Towers',
    CMCSA: 'Cable & Equipment',
    CHTR: 'Cable & Equipment',
    NOK: 'Cable & Equipment',
    ERIC: 'Cable & Equipment'
  };

  const sectorWeights = {
    'Mobile & Fixed Telecom': 0,
    'Digital Infrastructure & Towers': 0,
    'Cable & Equipment': 0
  };

  holdings.forEach(h => {
    const sec = sectorMapping[h.ticker] || 'Other';
    sectorWeights[sec] = (sectorWeights[sec] || 0) + h.weight;
  });

  const sectorData = Object.keys(sectorWeights).map(sec => ({
    sector: sec,
    weight: sectorWeights[sec]
  }));

  const barWidth = 280;
  const barHeight = 260;
  const margin = { top: 15, right: 45, bottom: 15, left: 125 };
  const innerWidth = barWidth - margin.left - margin.right;
  const innerHeight = barHeight - margin.top - margin.bottom;

  const svgBar = d3.select(barContainer)
    .append('svg')
    .attr('width', barWidth)
    .attr('height', barHeight)
    .append('g')
    .attr('transform', `translate(${margin.left}, ${margin.top})`);

  const x = d3.scaleLinear()
    .domain([0, 60])
    .range([0, innerWidth]);

  const y = d3.scaleBand()
    .range([0, innerHeight])
    .domain(sectorData.map(d => d.sector))
    .padding(0.25);

  svgBar.append('g')
    .call(d3.axisLeft(y))
    .selectAll('text')
    .style('font-size', '9px')
    .style('font-family', 'Inter, sans-serif')
    .style('fill', '#2b1c24');

  svgBar.selectAll('myBars')
    .data(sectorData)
    .enter()
    .append('rect')
    .attr('x', x(0))
    .attr('y', d => y(d.sector))
    .attr('width', d => x(d.weight))
    .attr('height', y.bandwidth())
    .attr('fill', '#6B2D4F')
    .attr('rx', 4);

  svgBar.selectAll('myText')
    .data(sectorData)
    .enter()
    .append('text')
    .attr('x', d => x(d.weight) + 6)
    .attr('y', d => y(d.sector) + y.bandwidth() / 2 + 4)
    .style('font-size', '10px')
    .style('font-family', 'Inter, sans-serif')
    .style('fill', '#6B2D4F')
    .style('font-weight', '700')
    .text(d => `${d.weight}%`);
}

// ==========================================
// Backtest Engine & Chart
// ==========================================

function runBacktest(holdings) {
  const dateMap = {};
  holdings.forEach((h) => {
    if (!h.values || h.values.length < 50) return;
    h.values.forEach(v => {
      if (!dateMap[v.date]) dateMap[v.date] = {};
      dateMap[v.date][h.ticker] = v.close;
    });
  });

  const sortedDates = Object.keys(dateMap).sort((a, b) => (a < b ? -1 : 1));
  if (sortedDates.length < 60) return null;

  const holdingTimeSeries = {};
  holdings.forEach(h => {
    if (!h.values || h.values.length < 50) return;
    const closes = h.values.map(v => v.close);
    const sma50 = calculateSMA(closes, 50);
    const sma200 = calculateSMA(closes, 200);
    const macdData = calculateMACD(closes, 12, 26, 9);
    
    holdingTimeSeries[h.ticker] = h.values.map((v, i) => {
      const prevSma50 = i >= 1 ? sma50[i-1] : null;
      const prevSma200 = i >= 1 ? sma200[i-1] : null;
      const prevMacd = i >= 1 ? macdData.macd[i-1] : null;
      const prevSignal = i >= 1 ? macdData.signal[i-1] : null;

      let isBullish = false;
      if (prevMacd !== null && prevSignal !== null && prevSma50 !== null && prevSma200 !== null) {
        if (prevMacd > prevSignal && prevSma50 > prevSma200) {
          isBullish = true;
        }
      }
      return {
        date: v.date,
        close: v.close,
        isBullish
      };
    });
  });

  const dailyDataByDate = {};
  holdings.forEach(h => {
    const ts = holdingTimeSeries[h.ticker];
    if (!ts) return;
    ts.forEach(item => {
      if (!dailyDataByDate[item.date]) dailyDataByDate[item.date] = {};
      dailyDataByDate[item.date][h.ticker] = {
        close: item.close,
        isBullish: item.isBullish
      };
    });
  });

  const validDates = sortedDates.slice(50);
  if (validDates.length < 10) return null;

  let bhCumulative = 1.0;
  let sigCumulative = 1.0;

  const bhReturns = [];
  const sigReturns = [];
  const series = [];

  series.push({
    date: validDates[0],
    buyAndHold: 1.0,
    signalStrategy: 1.0
  });

  for (let i = 1; i < validDates.length; i++) {
    const prevDate = validDates[i-1];
    const currDate = validDates[i];

    const prevPrices = dailyDataByDate[prevDate];
    const currPrices = dailyDataByDate[currDate];

    if (!prevPrices || !currPrices) continue;

    let dayBhReturn = 0;
    let daySigReturn = 0;

    holdings.forEach(h => {
      const pPrev = prevPrices[h.ticker]?.close;
      const pCurr = currPrices[h.ticker]?.close;
      const isBullishPrev = prevPrices[h.ticker]?.isBullish || false;
      const weight = h.weight / 100;

      if (pPrev && pCurr && pPrev > 0) {
        const assetReturn = (pCurr - pPrev) / pPrev;
        dayBhReturn += weight * assetReturn;
        if (isBullishPrev) {
          daySigReturn += weight * assetReturn;
        }
      }
    });

    bhReturns.push(dayBhReturn);
    sigReturns.push(daySigReturn);

    bhCumulative *= (1 + dayBhReturn);
    sigCumulative *= (1 + daySigReturn);

    series.push({
      date: currDate,
      buyAndHold: bhCumulative,
      signalStrategy: sigCumulative
    });
  }

  const computeMetrics = (returns, cumulativeSeries) => {
    const totalReturn = (cumulativeSeries[cumulativeSeries.length - 1].value - 1) * 100;
    
    const mean = returns.reduce((a, b) => a + b, 0) / (returns.length || 1);
    const variance = returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (returns.length || 1);
    const dailyVol = Math.sqrt(variance);
    const annVol = dailyVol * Math.sqrt(252) * 100;

    let peak = 1.0;
    let maxDd = 0;
    cumulativeSeries.forEach(s => {
      if (s.value > peak) peak = s.value;
      const dd = (peak - s.value) / peak;
      if (dd > maxDd) maxDd = dd;
    });
    const maxDrawdown = maxDd * 100;

    return {
      totalReturn: totalReturn.toFixed(2),
      annVol: annVol.toFixed(2),
      maxDrawdown: maxDrawdown.toFixed(2)
    };
  };

  const bhSeriesFormatted = series.map(s => ({ date: s.date, value: s.buyAndHold }));
  const sigSeriesFormatted = series.map(s => ({ date: s.date, value: s.signalStrategy }));

  const bhMetrics = computeMetrics(bhReturns, bhSeriesFormatted);
  const sigMetrics = computeMetrics(sigReturns, sigSeriesFormatted);

  return {
    series,
    bhMetrics,
    sigMetrics
  };
}

function renderBacktestChart(backtestResult) {
  const container = document.getElementById('backtest-chart-container');
  const metricsContainer = document.getElementById('backtest-metrics-container');
  container.innerHTML = '';

  const data = backtestResult.series;

  const margin = { top: 25, right: 30, bottom: 30, left: 50 };
  const width = Math.max(container.clientWidth || 650, 600) - margin.left - margin.right;
  const height = 300 - margin.top - margin.bottom;

  const svg = d3.select(container)
    .append('svg')
    .attr('width', width + margin.left + margin.right)
    .attr('height', height + margin.top + margin.bottom)
    .append('g')
    .attr('transform', `translate(${margin.left}, ${margin.top})`);

  const parseDate = d3.timeParse('%Y-%m-%d');
  const formattedData = data.map(d => ({
    date: parseDate(d.date) || new Date(d.date),
    buyAndHold: d.buyAndHold,
    signalStrategy: d.signalStrategy
  }));

  const x = d3.scaleTime()
    .domain(d3.extent(formattedData, d => d.date))
    .range([0, width]);

  const yMin = d3.min(formattedData, d => Math.min(d.buyAndHold, d.signalStrategy)) * 0.98;
  const yMax = d3.max(formattedData, d => Math.max(d.buyAndHold, d.signalStrategy)) * 1.02;

  const y = d3.scaleLinear()
    .domain([yMin, yMax])
    .range([height, 0]);

  svg.append('g')
    .attr('transform', `translate(0, ${height})`)
    .call(d3.axisBottom(x).ticks(6))
    .selectAll('text')
    .style('font-family', 'Inter, sans-serif')
    .style('font-size', '10px')
    .style('fill', '#7A6B70');

  svg.append('g')
    .call(d3.axisLeft(y).ticks(6).tickFormat(d => d.toFixed(2)))
    .selectAll('text')
    .style('font-family', 'Inter, sans-serif')
    .style('font-size', '10px')
    .style('fill', '#7A6B70');

  const lineBH = d3.line()
    .x(d => x(d.date))
    .y(d => y(d.buyAndHold));

  const lineSig = d3.line()
    .x(d => x(d.date))
    .y(d => y(d.signalStrategy));

  svg.append('path')
    .datum(formattedData)
    .attr('fill', 'none')
    .attr('stroke', '#6B2D4F')
    .attr('stroke-width', 2.5)
    .attr('d', lineBH);

  svg.append('path')
    .datum(formattedData)
    .attr('fill', 'none')
    .attr('stroke', '#5C9E7A')
    .attr('stroke-width', 2.5)
    .attr('stroke-dasharray', '4,4')
    .attr('d', lineSig);

  // Legend
  const legend = svg.append('g')
    .attr('transform', `translate(10, 0)`);

  legend.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 20).attr('y2', 0).attr('stroke', '#6B2D4F').attr('stroke-width', 2.5);
  legend.append('text').attr('x', 25).attr('y', 4).style('font-size', '11px').style('font-family', 'Inter, sans-serif').style('fill', '#2b1c24').text('Buy-and-Hold Portfolio');

  legend.append('line').attr('x1', 170).attr('y1', 0).attr('x2', 190).attr('y2', 0).attr('stroke', '#5C9E7A').attr('stroke-width', 2.5).attr('stroke-dasharray', '4,4');
  legend.append('text').attr('x', 195).attr('y', 4).style('font-size', '11px').style('font-family', 'Inter, sans-serif').style('fill', '#2b1c24').text('MACD Signal Strategy');

  const { bhMetrics, sigMetrics } = backtestResult;
  metricsContainer.innerHTML = `
    <div class="table-wrapper" style="margin-top: 1rem;">
      <table class="portfolio-table">
        <thead>
          <tr>
            <th>Strategy Performance Metric</th>
            <th>Buy-and-Hold Portfolio</th>
            <th>MACD Signal Strategy (Cash on Neutral/Bearish)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Total Return (%)</strong></td>
            <td><span class="${Number(bhMetrics.totalReturn) >= 0 ? 'text-green' : 'text-red'}">${bhMetrics.totalReturn}%</span></td>
            <td><span class="${Number(sigMetrics.totalReturn) >= 0 ? 'text-green' : 'text-red'}">${sigMetrics.totalReturn}%</span></td>
          </tr>
          <tr>
            <td><strong>Annualised Volatility (%)</strong></td>
            <td>${bhMetrics.annVol}%</td>
            <td>${sigMetrics.annVol}%</td>
          </tr>
          <tr>
            <td><strong>Maximum Drawdown (%)</strong></td>
            <td>${bhMetrics.maxDrawdown}%</td>
            <td>${sigMetrics.maxDrawdown}%</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="field-hint" style="margin-top: 0.75rem; text-align: center; font-style: italic;">
      * Note: Signals are lagged one day; transaction costs are not modelled.
    </p>
  `;
}
