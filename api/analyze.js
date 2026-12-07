
const BASE_URL = "https://data-api.binance.vision/api/v3/klines";

const ALLOWED_SYMBOLS = [
  "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT",
  "XRPUSDT", "DOGEUSDT", "ADAUSDT", "TRXUSDT",
  "LINKUSDT", "AVAXUSDT", "LTCUSDT", "DOTUSDT"
];

const INTERVALS = ["1m", "5m", "15m"];
const DURATION_OPTIONS = [1, 2, 3, 5];

const INTERVAL_ALIASES = {
  "1min": "1m",
  "5min": "5m",
  "15min": "15m"
};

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

function emaSeries(values, period) {
  const result = Array(values.length).fill(null);
  if (values.length < period) return result;

  const multiplier = 2 / (period + 1);
  let current = values.slice(0, period).reduce((a, b) => a + b, 0) / period;

  result[period - 1] = current;

  for (let i = period; i < values.length; i++) {
    current = (values[i] - current) * multiplier + current;
    result[i] = current;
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

  const fastEMA = emaSeries(values, 12);
  const slowEMA = emaSeries(values, 26);
  const macdValues = Array(values.length).fill(null);

  for (let i = 0; i < values.length; i++) {
    if (fastEMA[i] !== null && slowEMA[i] !== null) {
      macdValues[i] = fastEMA[i] - slowEMA[i];
    }
  }

  const validMACD = macdValues.filter(v => v !== null);
  const signalValues = emaSeries(validMACD, 9);
  const signalMap = Array(values.length).fill(null);

  let signalIndex = 0;

  for (let i = 0; i < values.length; i++) {
    if (macdValues[i] !== null) {
      signalMap[i] = signalValues[signalIndex];
      signalIndex++;
    }
  }

  const histogramValues = macdValues.map((value, i) => {
    if (value === null || signalMap[i] === null) return null;
    return value - signalMap[i];
  });

  const indices = histogramValues
    .map((value, index) => value !== null ? index : -1)
    .filter(index => index !== -1);

  if (indices.length < 3) {
    throw new Error("No hay suficientes valores MACD para evaluar el impulso.");
  }

  const lastIndex = indices[indices.length - 1];
  const previousIndex = indices[indices.length - 2];
  const previous2Index = indices[indices.length - 3];

  const macd = macdValues[lastIndex];
  const signal = signalMap[lastIndex];
  const histogram = histogramValues[lastIndex];

  const previousMACD = macdValues[previousIndex];
  const previousSignal = signalMap[previousIndex];
  const previousHistogram = histogramValues[previousIndex];
  const previous2Histogram = histogramValues[previous2Index];

  const histogramRising =
    histogram > previousHistogram &&
    previousHistogram > previous2Histogram;

  const histogramFalling =
    histogram < previousHistogram &&
    previousHistogram < previous2Histogram;

  const macdRising = macd > previousMACD;
  const macdFalling = macd < previousMACD;

  const bullishRecovery = histogramRising && macdRising;
  const bearishRecovery = histogramFalling && macdFalling;

  const crossUp =
    macd > signal && previousMACD <= previousSignal;

  const crossDown =
    macd < signal && previousMACD >= previousSignal;

  const bullishMomentum = histogram > 0 || bullishRecovery;
  const bearishMomentum = histogram < 0 || bearishRecovery;

  let momentum = "NEUTRO";

  if (histogram > 0 && macdRising) {
    momentum = "ALCISTA";
  } else if (histogram < 0 && macdFalling) {
    momentum = "BAJISTA";
  } else if (bullishRecovery) {
    momentum = "RECUPERACION_ALCISTA";
  } else if (bearishRecovery) {
    momentum = "RECUPERACION_BAJISTA";
  } else if (histogram > 0) {
    momentum = "ALCISTA_DEBIL";
  } else if (histogram < 0) {
    momentum = "BAJISTA_DEBIL";
  }

  return {
    macd,
    signal,
    histogram,
    previousMACD,
    previousSignal,
    previousHistogram,
    previous2Histogram,
    histogramRising,
    histogramFalling,
    macdRising,
    macdFalling,
    bullishRecovery,
    bearishRecovery,
    crossUp,
    crossDown,
    bullishMomentum,
    bearishMomentum,
    momentum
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

function assessTimeframes(direction, a1, a5, a15) {
  const trend = direction === "CALL" ? "ALCISTA" : "BAJISTA";
  const opposite = direction === "CALL" ? "BAJISTA" : "ALCISTA";

  const fiveMatches = a5.trend === trend;
  const fifteenMatches = a15.trend === trend;
  const fiveOpposes = a5.trend === opposite;
  const fifteenOpposes = a15.trend === opposite;

  const higherAligned = fiveMatches && fifteenMatches;
  const higherOpposed = fiveOpposes && fifteenOpposes;

  const partialContradiction =
    (fiveMatches && fifteenOpposes) ||
    (fiveOpposes && fifteenMatches);

  const shortTermOpposed = a1.trend === opposite;
  const shortTermAligned = a1.trend === trend;

  let state = "SIN_ALINEACION";
  let title = "CONTEXTO SIN ALINEACIÓN";
  let explanation = "Las temporalidades no muestran una alineación suficiente.";

  if (higherOpposed) {
    state = "CONTRADICCION_FUERTE";
    title = "CONTRADICCIÓN MULTITEMPORAL";
    explanation =
      `Las temporalidades de 5 y 15 minutos están alineadas en contra del escenario ${direction}.`;
  } else if (partialContradiction) {
    state = "CONTRADICCION_PARCIAL";
    title = "EN OBSERVACIÓN";
    explanation =
      "Las temporalidades superiores presentan direcciones diferentes.";
  } else if (higherAligned && shortTermOpposed) {
    state = "RETROCESO_CORTO_PLAZO";
    title = "POSIBLE RETROCESO";
    explanation =
      "Las temporalidades superiores mantienen la dirección, pero el minuto muestra movimiento contrario.";
  } else if (higherAligned && shortTermAligned) {
    state = "ALINEACION_COMPLETA";
    title = "ALINEACIÓN MULTITEMPORAL";
    explanation = "Las tres temporalidades muestran la misma dirección.";
  } else if (higherAligned) {
    state = "ALINEACION_SUPERIOR";
    title = "ALINEACIÓN SUPERIOR";
    explanation =
      "Las temporalidades superiores coinciden, pero el minuto todavía no confirma dirección.";
  }

  return {
    direction,
    fiveMinuteTrend: a5.trend,
    fifteenMinuteTrend: a15.trend,
    oneMinuteTrend: a1.trend,
    higherAligned,
    higherOpposed,
    partialContradiction,
    shortTermOpposed,
    shortTermAligned,
    state,
    title,
    explanation
  };
}

// Evaluación independiente de agotamiento y recuperación.
// Nunca autoriza una entrada por sí sola.
function evaluateRecovery(direction, a1, previousRsi, previousEMA9) {
  const bullish = direction === "CALL";
  const last = a1.last;
  const previous = a1.previousCandle;
  const macd = a1.macd;

  const rsiImproving = bullish
    ? a1.rsi > previousRsi
    : a1.rsi < previousRsi;

  const rsiExtreme = bullish
    ? a1.rsi <= 35
    : a1.rsi >= 65;

  const histogramImproving = bullish
    ? macd.histogram > macd.previousHistogram
    : macd.histogram < macd.previousHistogram;

  const macdGapNow = Math.abs(macd.macd - macd.signal);
  const macdGapBefore = Math.abs(
    macd.previousMACD - macd.previousSignal
  );

  const macdApproachingCross =
    macdGapNow < macdGapBefore;

  const emaReclaimed = bullish
    ? last.close > a1.ema9 && previous.close <= previousEMA9
    : last.close < a1.ema9 && previous.close >= previousEMA9;

  const reversalCandle = bullish
    ? last.close > last.open && last.close > previous.close
    : last.close < last.open && last.close < previous.close;

  const checks = [
    {
      name: bullish ? "RSI recuperándose" : "RSI debilitándose",
      ok: rsiImproving
    },
    {
      name: bullish ? "Histograma MACD mejorando" : "Histograma MACD debilitándose",
      ok: histogramImproving
    },
    {
      name: "Líneas MACD acercándose a un posible cruce",
      ok: macdApproachingCross
    },
    {
      name: bullish ? "Precio recuperando EMA9" : "Precio perdiendo EMA9",
      ok: emaReclaimed
    },
    {
      name: bullish ? "Vela de reversión alcista" : "Vela de reversión bajista",
      ok: reversalCandle
    }
  ];

  const score = checks.filter(item => item.ok).length;

  let state = "SIN_EVIDENCIA";
  let title = "SIN EVIDENCIA DE RECUPERACIÓN";
  let explanation = "Todavía no hay suficientes indicios de agotamiento del retroceso.";

  if (score >= 4) {
    state = "RECUPERACION_TECNICA";
    title = "RECUPERACIÓN TÉCNICA EN DESARROLLO";
    explanation =
      "Varios indicadores muestran recuperación. Se necesita mantener la confirmación y validar los demás filtros.";
  } else if (score === 3) {
    state = "RECUPERACION_EN_DESARROLLO";
    title = "RECUPERACIÓN EN DESARROLLO";
    explanation =
      "Hay señales iniciales de recuperación, pero todavía falta confirmación.";
  } else if (score === 2) {
    state = "AGOTAMIENTO_INICIAL";
    title = "POSIBLE AGOTAMIENTO";
    explanation =
      "Algunos indicadores comienzan a perder fuerza. Aún no existe confirmación de reversión.";
  }

  return {
    direction,
    state,
    title,
    score,
    total: checks.length,
    checks,
    rsi: round(a1.rsi, 4),
    previousRsi: round(previousRsi, 4),
    rsiExtreme,
    macdMomentum: macd.momentum,
    histogramImproving,
    macdApproachingCross,
    emaReclaimed,
    reversalCandle,
    explanation,
    warning:
      "Esta evaluación es informativa. No confirma una entrada ni sustituye los ocho criterios técnicos."
  };
}

function evaluateSetup(direction, a1, a5, a15, ages, levels, allDataFresh) {
  const bullish = direction === "CALL";
  const trend = bullish ? "ALCISTA" : "BAJISTA";

  const score1 = bullish ? a1.bullish : a1.bearish;
  const last = a1.last;
  const previousClose = a1.previousClose;
  const macd = a1.macd;

  const candleConfirmed = bullish
    ? last.close > last.open && last.close > previousClose
    : last.close < last.open && last.close < previousClose;

  const roomToLevel = bullish
    ? levels.resistance - last.close
    : last.close - levels.support;

  const enoughRoom =
    roomToLevel > 0 &&
    roomToLevel >= Math.max(a1.atr * 0.35, last.close * 0.0001);

  const macdConfirmed = bullish
    ? macd.bullishMomentum
    : macd.bearishMomentum;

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
      name: `MACD con impulso ${bullish ? "alcista" : "bajista"}`,
      ok: macdConfirmed
    }
  ];

  const confirmed = checks.filter(c => c.ok).length;
  const context = assessTimeframes(direction, a1, a5, a15);

  let state = "ESPERAR";
  let stateTitle = "ESPERAR";
  let explanation = "No hay suficientes condiciones para validar el escenario.";

  if (confirmed === checks.length) {
    state = "CONFIRMADA";
    stateTitle = "ENTRADA CONFIRMADA";
    explanation = "Se cumplen todas las confirmaciones técnicas del escenario.";
  } else if (context.higherOpposed) {
    state = "INVALIDADA";
    stateTitle = "ESCENARIO INVALIDADO";
    explanation = context.explanation;
  } else if (context.partialContradiction) {
    state = "OBSERVACION";
    stateTitle = "EN OBSERVACIÓN";
    explanation = context.explanation;
  } else if (context.higherAligned && context.shortTermOpposed) {
    state = "FORMACION";
    stateTitle = "RETROCESO EN OBSERVACIÓN";
    explanation =
      "Las temporalidades superiores mantienen la dirección, pero el minuto presenta un movimiento contrario. Esperar confirmación de recuperación.";
  } else if (
    context.higherAligned &&
    score1 >= 3 &&
    confirmed >= 5
  ) {
    state = "FORMACION";
    stateTitle = "SEÑAL EN FORMACIÓN";
    explanation =
      "Las temporalidades superiores están alineadas. El escenario todavía necesita confirmaciones.";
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
    explanation,
    timeframeAssessment: context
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

    const closes1 = candles1.map(c => c.close);
    const previousRsi = calculateRSI(closes1.slice(0, -1));
    const previousEMA9 = ema(closes1.slice(0, -1), 9);

    a1.atr = atr;
    a1.last = candles1[candles1.length - 1];
    a1.previousCandle = candles1[candles1.length - 2];
    a1.previousClose = a1.previousCandle.close;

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

    const recoveryAssessment = evaluateRecovery(
      selectedSetup.direction,
      a1,
      previousRsi,
      previousEMA9
    );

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
      : selectedSetup.explanation;

    const confidenceLabel =
      confidenceScore >= 87 ? "FUERTE" :
      confidenceScore >= 62 ? "MODERADA" :
      "DÉBIL";

    const priceDecimals =
      ["BTCUSDT", "ETHUSDT", "BNBUSDT"].includes(symbol) ? 2 : 8;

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

      recoveryAssessment,

      scores: {
        bullish: a1.bullish,
        bearish: a1.bearish,
        required: 4
      },

      indicators: {
        RSI: round(rsi, 4),
        RSIprevious: round(previousRsi, 4),
        EMA9: round(a1.ema9, priceDecimals),
        EMA21: round(a1.ema21, priceDecimals),
        EMA9previous: round(previousEMA9, priceDecimals),
        MACD: round(a1.macd.macd, priceDecimals),
        MACDSignal: round(a1.macd.signal, priceDecimals),
        MACDHistogram: round(a1.macd.histogram, priceDecimals),
        MACDPreviousHistogram: round(a1.macd.previousHistogram, priceDecimals),
        ATR: round(atr, priceDecimals)
      },

      macdAnalysis: {
        momentum: a1.macd.momentum,
        histogramRising: a1.macd.histogramRising,
        histogramFalling: a1.macd.histogramFalling,
        macdRising: a1.macd.macdRising,
        macdFalling: a1.macd.macdFalling,
        bullishRecovery: a1.macd.bullishRecovery,
        bearishRecovery: a1.macd.bearishRecovery,
        crossUp: a1.macd.crossUp,
        crossDown: a1.macd.crossDown,
        bullishMomentum: a1.macd.bullishMomentum,
        bearishMomentum: a1.macd.bearishMomentum,
        explanation:
          a1.macd.momentum === "RECUPERACION_ALCISTA"
            ? "El histograma mejora durante dos velas y la línea MACD sube."
            : a1.macd.momentum === "RECUPERACION_BAJISTA"
              ? "El histograma se debilita durante dos velas y la línea MACD baja."
              : a1.macd.momentum === "ALCISTA"
                ? "MACD sobre su línea de señal con impulso alcista."
                : a1.macd.momentum === "BAJISTA"
                  ? "MACD bajo su línea de señal con impulso bajista."
                  : "El MACD no muestra todavía una aceleración direccional suficiente."
      },

      multiTimeframeAssessment: {
        CALL: callSetup.timeframeAssessment,
        PUT: putSetup.timeframeAssessment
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
