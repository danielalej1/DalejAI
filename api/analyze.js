
const BASE_URL = "https://data-api.binance.vision/api/v3/klines";

const ALLOWED_SYMBOLS = [
  "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT",
  "XRPUSDT", "DOGEUSDT", "ADAUSDT", "TRXUSDT",
  "LINKUSDT", "AVAXUSDT", "LTCUSDT", "DOTUSDT"
];

const INTERVALS = ["1m", "5m", "15m"];

const INTERVAL_ALIASES = {
  "1min": "1m",
  "5min": "5m",
  "15min": "15m"
};

const DURATION_OPTIONS = [1, 2, 3, 5];

// Tolerancias para velas cerradas.
// Se añade margen para no rechazar velas recientes por unos segundos.
const FRESHNESS_LIMITS = {
  "1m": 75,
  "5m": 360,
  "15m": 960
};

function ema(values, period) {
  if (values.length < period) return null;

  const multiplier = 2 / (period + 1);
  let result = values.slice(0, period).reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < values.length; i++) {
    result = (values[i] - result) * multiplier + result;
  }

  return result;
}

function calculateRSI(values, period = 14) {
  if (values.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = values.length - period; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    if (change > 0) gains += change;
    else losses += Math.abs(change);
  }

  const averageGain = gains / period;
  const averageLoss = losses / period;

  if (averageLoss === 0) return 100;

  const rs = averageGain / averageLoss;
  return 100 - 100 / (1 + rs);
}

function calculateATR(candles, period = 14) {
  if (candles.length < period + 1) return null;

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

function calculateMACD(values) {
  if (values.length < 35) {
    throw new Error("No hay suficientes datos para calcular MACD.");
  }

  const fast = [];
  const slow = [];

  const multiplierFast = 2 / 10;
  const multiplierSlow = 2 / 27;

  let fastValue = values.slice(0, 9).reduce((a, b) => a + b, 0) / 9;
  let slowValue = values.slice(0, 26).reduce((a, b) => a + b, 0) / 26;

  for (let i = 0; i < values.length; i++) {
    if (i >= 9) {
      fastValue = (values[i] - fastValue) * multiplierFast + fastValue;
    }

    if (i >= 26) {
      slowValue = (values[i] - slowValue) * multiplierSlow + slowValue;
    }

    fast.push(fastValue);
    slow.push(slowValue);
  }

  const macdValues = values.map((_, i) => fast[i] - slow[i]);

  let signal = macdValues.slice(0, 9).reduce((a, b) => a + b, 0) / 9;
  const signalMultiplier = 2 / 10;

  for (let i = 9; i < macdValues.length; i++) {
    signal = (macdValues[i] - signal) * signalMultiplier + signal;
  }

  const macd = macdValues[macdValues.length - 1];

  return {
    macd,
    signal,
    histogram: macd - signal
  };
}

function getTrend(candles) {
  const closes = candles.map(c => c.close);

  const fastEMA = ema(closes, 9);
  const slowEMA = ema(closes, 21);
  const rsi = calculateRSI(closes);
  const macd = calculateMACD(closes);

  const last = candles[candles.length - 1];

  const bullish =
    Number(fastEMA > slowEMA) +
    Number(last.close > fastEMA) +
    Number(rsi !== null && rsi > 50) +
    Number(macd.histogram > 0) +
    Number(last.close > candles[candles.length - 2].close);

  const bearish =
    Number(fastEMA < slowEMA) +
    Number(last.close < fastEMA) +
    Number(rsi !== null && rsi < 50) +
    Number(macd.histogram < 0) +
    Number(last.close < candles[candles.length - 2].close);

  let trend = "MIXTA";

  if (bullish >= 4 && bullish - bearish >= 2) {
    trend = "ALCISTA";
  } else if (bearish >= 4 && bearish - bullish >= 2) {
    trend = "BAJISTA";
  }

  return {
    trend,
    bullish,
    bearish,
    ema9: fastEMA,
    ema21: slowEMA,
    rsi,
    macd,
    last
  };
}

function getLevels(candles) {
  const closed = candles.slice(-30);

  return {
    support: Math.min(...closed.map(c => c.low)),
    resistance: Math.max(...closed.map(c => c.high))
  };
}

async function getCandles(symbol, interval) {
  const url = `${BASE_URL}?symbol=${symbol}&interval=${interval}&limit=100`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(
      `Binance respondió con error HTTP ${response.status} para ${interval}.`
    );
  }

  const data = await response.json();

  if (!Array.isArray(data) || data.length < 30) {
    throw new Error(`No hay suficientes velas para ${interval}.`);
  }

  const candles = data.map(k => ({
    time: Math.floor(k[0] / 1000),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
    closeTime: Number(k[6]),
    isClosed: Number(k[6]) < Date.now()
  })).filter(c =>
    c.isClosed &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.high >= c.low
  );

  if (candles.length < 35) {
    throw new Error(`No hay suficientes velas cerradas para ${interval}.`);
  }

  return candles;
}

function candleAge(candle) {
  return Math.max(
    0,
    Math.floor((Date.now() - candle.closeTime) / 1000)
  );
}

function evaluateSetup(direction, a1, a5, a15, ages, levels, allDataFresh) {
  const bullish = direction === "CALL";

  const trend = bullish ? "ALCISTA" : "BAJISTA";
  const oppositeTrend = bullish ? "BAJISTA" : "ALCISTA";

  const score1 = bullish ? a1.bullish : a1.bearish;

  const last = a1.last;
  const previousClose = a1.previousClose;

  const candleConfirmed = bullish
    ? last.close > last.open && last.close > previousClose
    : last.close < last.open && last.close < previousClose;

  const roomToLevel = bullish
    ? levels.resistance - last.close
    : last.close - levels.support;

  const enoughRoom =
    roomToLevel > 0 &&
    roomToLevel >= Math.max(a1.atr * 0.35, last.close * 0.0001);

  const checks = [
    {
      name: `Tendencia de 15 minutos ${bullish ? "alcista" : "bajista"}`,
      ok: a15.trend === trend
    },
    {
      name: `Tendencia de 5 minutos ${bullish ? "alcista" : "bajista"}`,
      ok: a5.trend === trend
    },
    {
      name: `Fuerza ${bullish ? "alcista" : "bajista"} en 1 minuto`,
      ok: score1 >= 4
    },
    {
      name: `Vela de confirmación ${bullish ? "alcista" : "bajista"}`,
      ok: candleConfirmed
    },
    {
      name: "Espacio disponible hasta el nivel contrario",
      ok: enoughRoom
    },
    {
      name: "Datos recientes en las tres temporalidades",
      ok: allDataFresh
    },
    {
      name: "Última vela cerrada de 1 minuto reciente",
      ok: ages["1m"] <= FRESHNESS_LIMITS["1m"]
    },
    {
      name: `MACD con impulso ${bullish ? "positivo" : "negativo"}`,
      ok: bullish
        ? a1.macd.histogram > 0
        : a1.macd.histogram < 0
    }
  ];

  const confirmed = checks.filter(c => c.ok).length;

  const higherTimeframesAligned =
    a5.trend === trend &&
    a15.trend === trend;

  const higherTimeframesOpposed =
    a5.trend === oppositeTrend &&
    a15.trend === oppositeTrend;

  const shortTermOpposed = a1.trend === oppositeTrend;

  let state = "ESPERAR";
  let stateTitle = "ESPERAR";
  let explanation = "No hay suficientes condiciones para validar el escenario.";

  if (confirmed === checks.length) {
    state = "CONFIRMADA";
    stateTitle = "ENTRADA CONFIRMADA";
    explanation = "Se cumplen todas las confirmaciones técnicas del escenario.";
  } else if (
    higherTimeframesOpposed ||
    ((a5.trend === oppositeTrend || a15.trend === oppositeTrend) &&
      shortTermOpposed)
  ) {
    state = "INVALIDADA";
    stateTitle = "ESCENARIO INVALIDADO";
    explanation =
      "Las tendencias presentan contradicción suficiente para descartar este escenario.";
  } else if (
    higherTimeframesAligned &&
    score1 >= 3 &&
    confirmed >= 5
  ) {
    state = "FORMACION";
    stateTitle = "SEÑAL EN FORMACIÓN";
    explanation =
      "Las temporalidades superiores están alineadas, pero todavía faltan confirmaciones para autorizar una entrada.";
  }

  return {
    direction,
    confirmed,
    total: checks.length,
    checks,
    pending: checks.filter(c => !c.ok).map(c => c.name),
    ready: confirmed === checks.length,
    state,
    stateTitle,
    explanation
  };
}

function round(value, decimals = 8) {
  return value === null || !Number.isFinite(value)
    ? null
    : Number(value.toFixed(decimals));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Método no permitido."
    });
  }

  try {
    const symbol = String(
      req.query.symbol || "BTCUSDT"
    ).toUpperCase();

    let interval = String(
      req.query.interval || "1m"
    ).toLowerCase();

    interval = INTERVAL_ALIASES[interval] || interval;

    const duration = Number(req.query.duration || 1);

    if (!ALLOWED_SYMBOLS.includes(symbol)) {
      return res.status(400).json({
        success: false,
        error: "Activo no permitido."
      });
    }

    if (!INTERVALS.includes(interval)) {
      return res.status(400).json({
        success: false,
        error: "Temporalidad no permitida."
      });
    }

    if (!DURATION_OPTIONS.includes(duration)) {
      return res.status(400).json({
        success: false,
        error: "Duración no permitida."
      });
    }

    const [candles1, candles5, candles15] = await Promise.all([
      getCandles(symbol, "1m"),
      getCandles(symbol, "5m"),
      getCandles(symbol, "15m")
    ]);

    const a1 = getTrend(candles1);
    const a5 = getTrend(candles5);
    const a15 = getTrend(candles15);

    const atr = calculateATR(candles1);

    if (!Number.isFinite(atr) || atr <= 0) {
      throw new Error("No se pudo calcular un ATR válido.");
    }

    a1.atr = atr;
    a1.last = candles1[candles1.length - 1];
    a1.previousClose = candles1[candles1.length - 2].close;

    const ages = {
      "1m": candleAge(candles1[candles1.length - 1]),
      "5m": candleAge(candles5[candles5.length - 1]),
      "15m": candleAge(candles15[candles15.length - 1])
    };

    const allDataFresh =
      ages["1m"] <= FRESHNESS_LIMITS["1m"] &&
      ages["5m"] <= FRESHNESS_LIMITS["5m"] &&
      ages["15m"] <= FRESHNESS_LIMITS["15m"];

    const levels = getLevels(candles1);

    const callSetup = evaluateSetup(
      "CALL", a1, a5, a15, ages, levels, allDataFresh
    );

    const putSetup = evaluateSetup(
      "PUT", a1, a5, a15, ages, levels, allDataFresh
    );

    let selected = null;

    if (callSetup.ready && !putSetup.ready) {
      selected = callSetup;
    } else if (putSetup.ready && !callSetup.ready) {
      selected = putSetup;
    }

    const strongest =
      callSetup.confirmed >= putSetup.confirmed
        ? callSetup
        : putSetup;

    const signal = selected ? selected.direction : "ESPERAR";

    const selectedSetup = selected || strongest;

    const confidenceScore = Math.round(
      strongest.confirmed / strongest.total * 100
    );

    const rsi = a1.rsi;

    const rsiStatus = rsi >= 70
      ? "SOBRECOMPRA"
      : rsi <= 30
        ? "SOBREVENTA"
        : "NORMAL";

    const rsiAlert = rsiStatus === "SOBRECOMPRA"
      ? "RSI elevado. Precaución ante posibles retrocesos."
      : rsiStatus === "SOBREVENTA"
        ? "RSI bajo. Precaución ante posibles rebotes."
        : "RSI dentro de su rango habitual.";

    const reason = selected
      ? `Las ocho condiciones técnicas están confirmadas para ${selected.direction}.`
      : selectedSetup.state === "INVALIDADA"
        ? selectedSetup.explanation
        : `Faltan ${selectedSetup.pending.length} confirmaciones. ${selectedSetup.pending.join("; ")}.`;

    const confidenceLabel =
      confidenceScore >= 87 ? "FUERTE" :
      confidenceScore >= 62 ? "MODERADA" :
      "DÉBIL";

    const priceDecimals = symbol === "BTCUSDT" ||
      symbol === "ETHUSDT" ||
      symbol === "BNBUSDT"
        ? 2
        : 8;

    const result = {
      success: true,
      provider: "Binance",
      symbol,
      interval,
      duration,

      signal,
      entry: selected ? "ENTRADA CONFIRMADA" : "NO ENTRAR",
      reason,

      setupStatus: {
        state: selected ? "CONFIRMADA" : selectedSetup.state,
        title: selected ? "ENTRADA CONFIRMADA" : selectedSetup.stateTitle,
        direction: selectedSetup.direction,
        explanation: selected
          ? "Se cumplen todos los requisitos técnicos."
          : selectedSetup.explanation,
        pending: selectedSetup.pending
      },

      confidence: {
        score: confidenceScore,
        label: confidenceLabel,
        confirmed: strongest.confirmed,
        total: strongest.total,
        directionEvaluated: strongest.direction,
        meaning:
          "Porcentaje de criterios técnicos cumplidos. No representa una probabilidad de ganancia."
      },

      rsiStatus,
      rsiAlert,

      entryChecklist: {
        directionEvaluated: selectedSetup.direction,
        confirmed: selectedSetup.confirmed,
        total: selectedSetup.total,
        pending: selectedSetup.pending,
        checks: selectedSetup.checks,
        state: selected ? "CONFIRMADA" : selectedSetup.state,
        stateTitle: selected ? "ENTRADA CONFIRMADA" : selectedSetup.stateTitle,
        explanation: selected
          ? "Se cumplen todos los requisitos técnicos."
          : selectedSetup.explanation
      },

      scores: {
        bullish: a1.bullish,
        bearish: a1.bearish,
        required: 4
      },

      indicators: {
        RSI: round(rsi, 4),
        EMA9: round(a1.ema9, priceDecimals),
        EMA21: round(a1.ema21, priceDecimals),
        MACD: round(a1.macd.macd, priceDecimals),
        MACDHistogram: round(a1.macd.histogram, priceDecimals),
        ATR: round(atr, priceDecimals)
      },

      levels: {
        support: round(levels.support, priceDecimals),
        resistance: round(levels.resistance, priceDecimals)
      },

      dataFreshness: ages,
      freshnessLimits: FRESHNESS_LIMITS,
      allDataFresh,

      durationAssessment:
        `Operación de ${duration} minuto${duration > 1 ? "s" : ""}: la duración no modifica los requisitos de confirmación.`,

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
    };

    return res.status(200).json(result);

  } catch (error) {
    return res.status(500).json({
      success: false,
      provider: "Binance",
      error: error.message || "Error interno al analizar el mercado."
    });
  }
}
