
const ALLOWED_SYMBOLS = new Set([
  "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT",
  "XRPUSDT", "DOGEUSDT", "ADAUSDT", "TRXUSDT",
  "LINKUSDT", "AVAXUSDT", "LTCUSDT", "DOTUSDT"
]);

const INTERVALS = {
  "1min": "1m",
  "5min": "5m",
  "15min": "15m",
  "1m": "1m",
  "5m": "5m",
  "15m": "15m"
};

const INTERVAL_SECONDS = {
  "1m": 60,
  "5m": 300,
  "15m": 900
};

async function getCandles(symbol, interval) {
  const url = new URL(
    "https://data-api.binance.vision/api/v3/klines"
  );

  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", interval);
  url.searchParams.set("limit", "120");

  const response = await fetch(url.toString());

  if (!response.ok) {
    throw new Error(`Binance HTTP ${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data)) {
    throw new Error("Respuesta inválida de Binance");
  }

  const now = Date.now();

  return data
    .filter(c => Number(c[6]) < now)
    .map(c => ({
      time: Math.floor(Number(c[0]) / 1000),
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5]),
      closeTime: Number(c[6])
    }));
}

function ema(values, period) {
  if (values.length < period) return null;

  const multiplier = 2 / (period + 1);

  let result = values
    .slice(0, period)
    .reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < values.length; i++) {
    result = (values[i] - result) * multiplier + result;
  }

  return result;
}

function rsi(values, period = 14) {
  if (values.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];

    if (change > 0) gains += change;
    else losses += Math.abs(change);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    avgGain = (
      avgGain * (period - 1) + Math.max(change, 0)
    ) / period;

    avgLoss = (
      avgLoss * (period - 1) + Math.max(-change, 0)
    ) / period;
  }

  if (avgLoss === 0) return 100;

  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
}

function macd(values) {
  const line = [];

  for (let i = 0; i < values.length; i++) {
    const slice = values.slice(0, i + 1);

    if (slice.length < 26) continue;

    line.push(ema(slice, 12) - ema(slice, 26));
  }

  if (line.length < 9) return null;

  const signal = ema(line, 9);
  const current = line[line.length - 1];

  return {
    value: current,
    signal,
    histogram: current - signal
  };
}

function atr(candles, period = 14) {
  if (candles.length <= period) return null;

  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }

  const recent = ranges.slice(-period);

  return recent.reduce((a, b) => a + b, 0) / recent.length;
}

function analyzeTimeframe(candles) {
  if (candles.length < 50) {
    throw new Error(
      "No hay suficientes velas cerradas para analizar"
    );
  }

  const closes = candles.map(c => c.close);
  const last = candles[candles.length - 1];
  const previous = candles[candles.length - 2];

  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const rsiValue = rsi(closes);
  const macdValue = macd(closes);
  const atrValue = atr(candles);

  const recent = candles.slice(-20);

  const support = Math.min(...recent.map(c => c.low));
  const resistance = Math.max(...recent.map(c => c.high));

  let bullish = 0;
  let bearish = 0;

  if (ema9 > ema21) bullish++;
  if (ema9 < ema21) bearish++;

  if (last.close > ema9) bullish++;
  if (last.close < ema9) bearish++;

  if (rsiValue !== null) {
    if (rsiValue > 50 && rsiValue < 70) bullish++;
    if (rsiValue < 50 && rsiValue > 30) bearish++;
  }

  if (macdValue) {
    if (macdValue.histogram > 0) bullish++;
    if (macdValue.histogram < 0) bearish++;
  }

  if (last.close > previous.close) bullish++;
  if (last.close < previous.close) bearish++;

  const trend =
    ema9 > ema21 && last.close > ema9
      ? "ALCISTA"
      : ema9 < ema21 && last.close < ema9
        ? "BAJISTA"
        : "MIXTA";

  const nearSupport =
    atrValue !== null &&
    Math.abs(last.close - support) <= atrValue * 0.5;

  const nearResistance =
    atrValue !== null &&
    Math.abs(resistance - last.close) <= atrValue * 0.5;

  return {
    trend,
    bullish,
    bearish,
    last,
    previous,
    ema9,
    ema21,
    rsi: rsiValue,
    macd: macdValue,
    atr: atrValue,
    support,
    resistance,
    nearSupport,
    nearResistance
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Método no permitido"
    });
  }

  const symbol = String(req.query.symbol || "BTCUSDT")
    .toUpperCase()
    .replace("/", "")
    .trim();

  const interval = INTERVALS[
    String(req.query.interval || "1min")
  ];

  const duration = Number(req.query.duration || 1);

  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Criptomoneda no permitida"
    });
  }

  if (!interval) {
    return res.status(400).json({
      success: false,
      error: "Temporalidad no permitida"
    });
  }

  if (![1, 2, 3, 5].includes(duration)) {
    return res.status(400).json({
      success: false,
      error: "Duración no permitida"
    });
  }

  try {
    const [candles1m, candles5m, candles15m] =
      await Promise.all([
        getCandles(symbol, "1m"),
        getCandles(symbol, "5m"),
        getCandles(symbol, "15m")
      ]);

    const a1 = analyzeTimeframe(candles1m);
    const a5 = analyzeTimeframe(candles5m);
    const a15 = analyzeTimeframe(candles15m);

    const now = Date.now();

    const ages = {
      "1m": Math.max(
        0,
        Math.floor((now - a1.last.closeTime) / 1000)
      ),
      "5m": Math.max(
        0,
        Math.floor((now - a5.last.closeTime) / 1000)
      ),
      "15m": Math.max(
        0,
        Math.floor((now - a15.last.closeTime) / 1000)
      )
    };

    const allDataFresh =
      ages["1m"] <= 120 &&
      ages["5m"] <= 600 &&
      ages["15m"] <= 1800;

    const bullishSetup =
      a15.trend === "ALCISTA" &&
      a5.trend === "ALCISTA" &&
      a1.bullish >= 4 &&
      a1.bullish > a1.bearish &&
      a1.last.close > a1.last.open &&
      !a1.nearResistance;

    const bearishSetup =
      a15.trend === "BAJISTA" &&
      a5.trend === "BAJISTA" &&
      a1.bearish >= 4 &&
      a1.bearish > a1.bullish &&
      a1.last.close < a1.last.open &&
      !a1.nearSupport;

    let signal = "ESPERAR";
    let entry = "NO ENTRAR";
    let reason = "No hay confirmaciones técnicas suficientes.";

    if (!allDataFresh) {
      reason = "Los datos están retrasados. Entrada bloqueada.";
    } else if (bullishSetup) {
      signal = "CALL";
      entry = ages["1m"] <= 15
        ? "ENTRAR AHORA"
        : "ESPERAR NUEVA CONFIRMACIÓN";

      reason = "Tendencia alcista alineada en 15m, 5m y 1m.";
    } else if (bearishSetup) {
      signal = "PUT";
      entry = ages["1m"] <= 15
        ? "ENTRAR AHORA"
        : "ESPERAR NUEVA CONFIRMACIÓN";

      reason = "Tendencia bajista alineada en 15m, 5m y 1m.";
    }

    if (signal !== "ESPERAR" && ages["1m"] > 15) {
      reason += " La última vela cerrada no es suficientemente reciente.";
    }

    const durationDescriptions = {
      1: "Operación de 1 minuto: requiere confirmación inmediata.",
      2: "Operación de 2 minutos: vigilar continuidad del movimiento.",
      3: "Operación de 3 minutos: buscar tendencia sostenida.",
      5: "Operación de 5 minutos: priorizar alineación de temporalidades."
    };

    return res.status(200).json({
      success: true,
      provider: "Binance",
      symbol,
      interval,
      duration,
      signal,
      entry,
      reason,

      scores: {
        bullish: a1.bullish,
        bearish: a1.bearish,
        required: 4
      },

      indicators: {
        RSI: a1.rsi,
        EMA9: a1.ema9,
        EMA21: a1.ema21,
        MACD: a1.macd?.value ?? null,
        MACDHistogram: a1.macd?.histogram ?? null,
        ATR: a1.atr
      },

      levels: {
        support: a1.support,
        resistance: a1.resistance
      },

      dataFreshness: ages,
      allDataFresh,

      durationAssessment: durationDescriptions[duration],

      multiTimeframe: {
        "1m": {
          trend: a1.trend,
          bullish: a1.bullish,
          bearish: a1.bearish,
          ageSeconds: ages["1m"]
        },
        "5m": {
          trend: a5.trend,
          bullish: a5.bullish,
          bearish: a5.bearish,
          ageSeconds: ages["5m"]
        },
        "15m": {
          trend: a15.trend,
          bullish: a15.bullish,
          bearish: a15.bearish,
          ageSeconds: ages["15m"]
        }
      },

      analyzedAt: new Date().toISOString()
    });

  } catch (error) {
    console.error("Binance analysis error:", error);

    return res.status(502).json({
      success: false,
      provider: "Binance",
      error: error.message || "No se pudo analizar el mercado"
    });
  }
}
