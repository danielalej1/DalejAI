
const BINANCE_URL = "https://data-api.binance.vision/api/v3/klines";

const ALLOWED_SYMBOLS = [
  "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT",
  "XRPUSDT", "DOGEUSDT", "ADAUSDT", "TRXUSDT",
  "LINKUSDT", "AVAXUSDT", "LTCUSDT", "DOTUSDT"
];

const INTERVALS = {
  "1min": "1m", "5min": "5m", "15min": "15m",
  "1m": "1m", "5m": "5m", "15m": "15m"
};

const DURATIONS = [1, 2, 3, 5];
const HISTORY_TTL_SECONDS = 604800;
const HISTORY_MAX_OBSERVATIONS = 12;

function round(value, decimals = 4) {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(decimals)) : 0;
}

function average(values) {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
}

function calculateEMA(values, period) {
  if (!values.length) return [];

  const multiplier = 2 / (period + 1);
  const result = [values[0]];
  let previous = values[0];

  for (let i = 1; i < values.length; i++) {
    previous = (values[i] - previous) * multiplier + previous;
    result.push(previous);
  }

  return result;
}

function calculateRSI(values, period = 14) {
  if (values.length <= period) return 50;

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
    avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
  }

  if (avgLoss === 0) return 100;

  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calculateMACD(values) {
  const ema12 = calculateEMA(values, 12);
  const ema26 = calculateEMA(values, 26);

  const macdLine = values.map((_, i) => ema12[i] - ema26[i]);
  const signalLine = calculateEMA(macdLine, 9);
  const histogram = macdLine.map((value, i) => value - signalLine[i]);

  const last = values.length - 1;
  const previous = Math.max(0, last - 1);

  return {
    macd: macdLine[last],
    signal: signalLine[last],
    histogram: histogram[last],
    previousMACD: macdLine[previous],
    previousSignal: signalLine[previous],
    previousHistogram: histogram[previous],
    crossUp:
      macdLine[previous] <= signalLine[previous] &&
      macdLine[last] > signalLine[last],
    crossDown:
      macdLine[previous] >= signalLine[previous] &&
      macdLine[last] < signalLine[last]
  };
}

function calculateATR(candles, period = 14) {
  if (candles.length < 2) return 0;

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

  return average(ranges.slice(-period));
}

function calculateLevels(candles) {
  const recent = candles.slice(-20);

  return {
    support: Math.min(...recent.map(c => c.low)),
    resistance: Math.max(...recent.map(c => c.high))
  };
}

async function fetchCandles(symbol, interval) {
  const url = new URL(BINANCE_URL);

  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", interval);
  url.searchParams.set("limit", "120");

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json" }
  });

  if (!response.ok) {
    throw new Error(
      `Binance respondió con error ${response.status} para ${interval}.`
    );
  }

  const data = await response.json();

  if (!Array.isArray(data)) {
    throw new Error(`Respuesta inválida de Binance para ${interval}.`);
  }

  const now = Date.now();

  const candles = data
    .filter(item => Number(item[6]) < now)
    .map(item => ({
      time: Math.floor(Number(item[0]) / 1000),
      open: Number(item[1]),
      high: Number(item[2]),
      low: Number(item[3]),
      close: Number(item[4]),
      volume: Number(item[5]),
      closeTime: Number(item[6])
    }))
    .filter(c =>
      Number.isFinite(c.close) &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low)
    );

  if (candles.length < 35) {
    throw new Error(`No hay suficientes velas cerradas para ${interval}.`);
  }

  return candles;
}

function analyzeTimeframe(candles) {
  const closes = candles.map(c => c.close);
  const ema9Values = calculateEMA(closes, 9);
  const ema21Values = calculateEMA(closes, 21);

  const last = candles[candles.length - 1];
  const previous = candles[candles.length - 2];

  const ema9 = ema9Values[ema9Values.length - 1];
  const ema21 = ema21Values[ema21Values.length - 1];

  const rsi = calculateRSI(closes, 14);
  const macd = calculateMACD(closes);
  const atr = calculateATR(candles, 14);
  const levels = calculateLevels(candles);

  const bullishChecks = [
    last.close > ema9,
    ema9 > ema21,
    rsi > 50,
    macd.histogram > 0,
    last.close > previous.close
  ];

  const bearishChecks = [
    last.close < ema9,
    ema9 < ema21,
    rsi < 50,
    macd.histogram < 0,
    last.close < previous.close
  ];

  const bullishScore = bullishChecks.filter(Boolean).length;
  const bearishScore = bearishChecks.filter(Boolean).length;

  let trend = "MIXTA";

  if (bullishScore >= 4 && bullishScore > bearishScore) {
    trend = "ALCISTA";
  } else if (bearishScore >= 4 && bearishScore > bullishScore) {
    trend = "BAJISTA";
  }

  const ageSeconds = Math.max(
    0,
    Math.floor((Date.now() - last.closeTime) / 1000)
  );

  return {
    last,
    previous,
    ema9,
    previousEMA9: ema9Values[ema9Values.length - 2],
    ema21,
    rsi,
    previousRsi: calculateRSI(closes.slice(0, -1), 14),
    macd: {
      ...macd,
      momentum:
        macd.histogram > macd.previousHistogram
          ? "FORTALECIENDO"
          : macd.histogram < macd.previousHistogram
            ? "DEBILITANDO"
            : "ESTABLE"
    },
    atr,
    levels,
    bullishScore,
    bearishScore,
    trend,
    ageSeconds,
    candles
  };
}

// ======================================================
// ANÁLISIS DE RECUPERACIÓN Y PRESIÓN CONTRARIA
// ======================================================

function evaluateRecovery(
  direction,
  a1,
  previousRsi,
  previousEMA9,
  higherTimeframes = {}
) {
  const bullish = direction === "CALL";
  const last = a1.last;
  const previous = a1.previous;
  const macd = a1.macd;

  const trend5 = higherTimeframes.trend5 || "MIXTA";
  const trend15 = higherTimeframes.trend15 || "MIXTA";

  const higherTimeframesAligned = bullish
    ? trend5 === "ALCISTA" && trend15 === "ALCISTA"
    : trend5 === "BAJISTA" && trend15 === "BAJISTA";

  const higherTimeframesOpposed = bullish
    ? trend5 === "BAJISTA" && trend15 === "BAJISTA"
    : trend5 === "ALCISTA" && trend15 === "ALCISTA";

  const rsiChange = a1.rsi - previousRsi;
  const histogramChange = macd.histogram - macd.previousHistogram;

  const rsiDirectional = bullish ? rsiChange > 0 : rsiChange < 0;
  const rsiOpposite = bullish ? rsiChange < 0 : rsiChange > 0;

  const histogramDirectional = bullish
    ? histogramChange > 0
    : histogramChange < 0;

  const histogramOpposite = bullish
    ? histogramChange < 0
    : histogramChange > 0;

  const macdAligned = bullish
    ? macd.histogram > 0
    : macd.histogram < 0;

  const macdOppositeSide = bullish
    ? macd.histogram < 0
    : macd.histogram > 0;

  const macdGapNow = Math.abs(macd.macd - macd.signal);
  const macdGapBefore = Math.abs(macd.previousMACD - macd.previousSignal);

  const macdGapWidening = macdGapNow > macdGapBefore;
  const macdGapNarrowing = macdGapNow < macdGapBefore;

  const priceDirectional = bullish
    ? last.close > a1.ema9
    : last.close < a1.ema9;

  const priceOpposite = bullish
    ? last.close < a1.ema9
    : last.close > a1.ema9;

  const emaCrossOpposite = bullish
    ? last.close < a1.ema9 && previous.close >= previousEMA9
    : last.close > a1.ema9 && previous.close <= previousEMA9;

  const candleDirectional = bullish
    ? last.close > last.open && last.close > previous.close
    : last.close < last.open && last.close < previous.close;

  const candleOpposite = bullish
    ? last.close < last.open && last.close < previous.close
    : last.close > last.open && last.close > previous.close;

  const macdCrossOpposite = bullish ? macd.crossDown : macd.crossUp;

  const continuationChecks = [
    { name: "RSI direccional", ok: rsiDirectional },
    { name: "Histograma MACD direccional", ok: histogramDirectional },
    { name: "Separación MACD aumentando", ok: macdGapWidening },
    { name: "Precio en lado correcto de EMA9", ok: priceDirectional },
    { name: "Vela de continuación", ok: candleDirectional }
  ];

  const exhaustionChecks = [
    { name: "RSI sin avance direccional", ok: !rsiDirectional },
    { name: "Histograma sin avance direccional", ok: !histogramDirectional },
    { name: "Líneas MACD acercándose", ok: macdGapNarrowing },
    { name: "Precio en lado contrario de EMA9", ok: priceOpposite },
    { name: "Vela contraria", ok: candleOpposite }
  ];

  const countertrendChecks = [
    { name: "RSI contrario", ok: rsiOpposite },
    { name: "Histograma MACD contrario", ok: histogramOpposite },
    { name: "Cruce MACD contrario", ok: macdCrossOpposite },
    { name: "Cruce de precio contra EMA9", ok: emaCrossOpposite },
    { name: "Vela contraria", ok: candleOpposite }
  ];

  const continuationScore = continuationChecks.filter(x => x.ok).length;
  const exhaustionScore = exhaustionChecks.filter(x => x.ok).length;
  const countertrendScore = countertrendChecks.filter(x => x.ok).length;

  const pullbackDetected =
    higherTimeframesAligned && countertrendScore >= 1;

  const pullbackRecoveryChecks = [
    { name: "Precio recuperó EMA9", ok: priceDirectional },
    { name: "Vela confirma recuperación", ok: candleDirectional },
    { name: "RSI mejora en dirección evaluada", ok: rsiDirectional },
    { name: "Histograma mejora en dirección evaluada", ok: histogramDirectional }
  ];

  const pullbackRecoveryScore =
    pullbackRecoveryChecks.filter(x => x.ok).length;

  const confirmedMomentumImprovement =
    rsiDirectional || histogramDirectional;

  const decelerationEvidence =
    confirmedMomentumImprovement ||
    macdGapNarrowing ||
    priceDirectional ||
    candleDirectional;

  const recoveryConfirmed =
    pullbackDetected &&
    pullbackRecoveryScore >= 3 &&
    priceDirectional &&
    candleDirectional &&
    confirmedMomentumImprovement;

  let pullbackState = "SIN_RETROCESO";
  let pullbackTitle = "SIN RETROCESO IDENTIFICADO";

  let pullbackExplanation =
    "No se detecta presión contraria suficiente dentro de una tendencia superior alineada.";

  if (pullbackDetected) {
    if (recoveryConfirmed) {
      pullbackState = "RECUPERACION_CONFIRMADA";
      pullbackTitle = "RECUPERACIÓN CONFIRMADA";
      pullbackExplanation =
        "El precio recuperó EMA9, la vela confirma y el RSI o el histograma mejora en la dirección evaluada.";
    } else if (pullbackRecoveryScore >= 2) {
      pullbackState = "RECUPERACION_INICIAL";
      pullbackTitle = "PRIMERAS SEÑALES DE RECUPERACIÓN";
      pullbackExplanation =
        "Aparecen al menos dos señales favorables, pero todavía falta confirmación suficiente.";
    } else if (decelerationEvidence) {
      pullbackState = "RETROCESO_EN_DESACELERACION";
      pullbackTitle = "RETROCESO PERDIENDO FUERZA";
      pullbackExplanation =
        "Algunas señales indican que la presión contraria podría estar perdiendo fuerza. Todavía no hay recuperación confirmada.";
    } else {
      pullbackState = "RETROCESO_ACTIVO";
      pullbackTitle = "RETROCESO TODAVÍA ACTIVO";
      pullbackExplanation =
        "La presión contraria continúa y todavía no aparecen suficientes señales de recuperación.";
    }
  }

  const pullbackRecovery = {
    state: pullbackState,
    title: pullbackTitle,
    score: pullbackRecoveryScore,
    total: 4,
    checks: pullbackRecoveryChecks,
    signals: {
      pullbackDetected,
      higherTimeframesAligned,
      priceDirectional,
      candleDirectional,
      rsiDirectional,
      histogramDirectional,
      confirmedMomentumImprovement,
      decelerationEvidence,
      recoveryConfirmed
    },
    explanation: pullbackExplanation,
    entryAuthorization: false,
    note: "La clasificación describe la fase del retroceso y no autoriza entradas."
  };

  let state = "MIXTO";
  let title = "MOVIMIENTO MIXTO";
  let explanation = "Los indicadores no muestran una condición dominante.";
  let marketReading = "SIN_CLASIFICAR";

  if (countertrendScore >= 4 && higherTimeframesOpposed) {
    state = "REVERSIÓN_CONFIRMADA";
    title = "REVERSIÓN RESPALDADA POR TEMPORALIDADES SUPERIORES";
    marketReading = "REVERSIÓN";
    explanation =
      "Las señales contrarias del minuto también están respaldadas por las temporalidades superiores.";
  } else if (higherTimeframesAligned && countertrendScore >= 3) {
    state = "RETROCESO";
    title = bullish
      ? "RETROCESO BAJISTA EN TENDENCIA ALCISTA"
      : "RETROCESO ALCISTA EN TENDENCIA BAJISTA";
    marketReading = "RETROCESO TEMPORAL";
    explanation =
      "El minuto muestra señales contrarias, pero 5 y 15 minutos mantienen la dirección principal.";
  } else if (higherTimeframesAligned && countertrendScore >= 1) {
    state = "PRESION_CONTRARIA";
    title = "PRESIÓN CONTRARIA DE CORTO PLAZO";
    marketReading = "PRESIÓN CONTRARIA";
    explanation =
      "Aparecen señales contrarias en el minuto mientras las temporalidades superiores mantienen la dirección principal.";
  } else if (countertrendScore >= 4 && !higherTimeframesAligned) {
    state = "PRESION_CONTRARIA";
    title = "PRESIÓN CONTRARIA SIN CONFIRMACIÓN MULTITEMPORAL";
    marketReading = "PRESIÓN CONTRARIA";
    explanation =
      "El minuto muestra señales contrarias, pero las temporalidades superiores no confirman conjuntamente una reversión.";
  } else if (
    continuationScore >= 3 &&
    countertrendScore <= 1 &&
    macdAligned
  ) {
    state = "CONTINUACION";
    title = bullish ? "CONTINUACIÓN ALCISTA" : "CONTINUACIÓN BAJISTA";
    marketReading = "CONTINUACIÓN";
    explanation = "Los indicadores muestran continuidad del impulso.";
  } else if (
    continuationScore >= 2 &&
    histogramDirectional &&
    macdOppositeSide &&
    countertrendScore <= 1
  ) {
    state = "RECUPERACION";
    title = "RECUPERACIÓN EN DESARROLLO";
    marketReading = "RECUPERACIÓN";
    explanation =
      "El impulso comienza a mejorar, pero el MACD todavía no está alineado.";
  } else if (exhaustionScore >= 3) {
    state = "AGOTAMIENTO";
    title = "POSIBLE AGOTAMIENTO";
    marketReading = "AGOTAMIENTO";
    explanation =
      "El impulso está perdiendo fuerza. Esto no confirma por sí solo una reversión.";
  } else if (exhaustionScore >= 2) {
    state = "AGOTAMIENTO_INICIAL";
    title = "INDICIOS DE AGOTAMIENTO";
    marketReading = "AGOTAMIENTO INICIAL";
    explanation = "Algunos indicadores comienzan a perder fuerza.";
  }

  const rsiStatus = a1.rsi >= 70
    ? "SOBRECOMPRA"
    : a1.rsi <= 30
      ? "SOBREVENTA"
      : "NORMAL";

  let warning =
    "Evaluación informativa. No autoriza entradas ni sustituye los ocho criterios técnicos.";

  if (rsiStatus === "SOBREVENTA") warning += " RSI en sobreventa.";
  else if (rsiStatus === "SOBRECOMPRA") warning += " RSI en sobrecompra.";

  return {
    direction,
    state,
    title,
    marketReading,
    higherTimeframes: {
      "5m": trend5,
      "15m": trend15,
      aligned: higherTimeframesAligned,
      opposed: higherTimeframesOpposed
    },
    score: continuationScore,
    total: 5,
    continuation: {
      score: continuationScore,
      total: 5,
      checks: continuationChecks
    },
    exhaustion: {
      score: exhaustionScore,
      total: 5,
      checks: exhaustionChecks
    },
    countertrend: {
      score: countertrendScore,
      total: 5,
      checks: countertrendChecks
    },
    pullbackRecovery,
    checks: continuationChecks,
    rsi: round(a1.rsi, 4),
    previousRsi: round(previousRsi, 4),
    rsiChange: round(rsiChange, 4),
    rsiStatus,
    rsiExtreme: a1.rsi >= 70 || a1.rsi <= 30,
    macdMomentum: macd.momentum,
    macdAligned,
    macdOppositeSide,
    histogramChange: round(histogramChange, 8),
    histogramDirectional,
    histogramOpposite,
    macdGapWidening,
    macdGapNarrowing,
    macdCrossOpposite,
    emaCrossOpposite,
    priceDirectional,
    priceOpposite,
    reversalCandle: candleOpposite,
    explanation,
    warning
  };
}

// ======================================================
// HISTORIAL PERSISTENTE UPSTASH REDIS
// ======================================================

function getRedisConfiguration() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) return null;

  return {
    url: url.replace(/\/+$/, ""),
    token
  };
}

async function redisCommand(command) {
  const config = getRedisConfiguration();

  if (!config) throw new Error("Upstash Redis no está configurado.");

  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command)
  });

  if (!response.ok) {
    throw new Error(`Error de Redis: HTTP ${response.status}`);
  }

  const data = await response.json();

  if (data.error) throw new Error(data.error);

  return data.result;
}

function getHistoryPhaseDescription(state) {
  const descriptions = {
    SIN_RETROCESO: "No hay retroceso identificado.",
    RETROCESO_ACTIVO: "La presión contraria continúa.",
    RETROCESO_EN_DESACELERACION:
      "La presión contraria muestra señales de desaceleración.",
    RECUPERACION_INICIAL: "Hay señales iniciales de recuperación.",
    RECUPERACION_CONFIRMADA:
      "Las señales actuales cumplen los requisitos de recuperación."
  };

  return descriptions[state] || "Estado en observación.";
}

// La fase almacenada siempre será la fase real del análisis.
// RETROCESO_REACTIVADO se conserva como transición, nunca como fase.
function classifyHistoricalMovement(previous, current, counterScore) {
  if (!previous) {
    return {
      state: current,
      transition: "PRIMERA_OBSERVACION",
      explanation: "No existe un análisis anterior guardado para comparar."
    };
  }

  const previousState = previous.state;
  const previousCounterScore = Number(previous.countertrendScore || 0);

  const recoveryStates = [
    "RETROCESO_EN_DESACELERACION",
    "RECUPERACION_INICIAL",
    "RECUPERACION_CONFIRMADA"
  ];

  const previousWasRecovering = recoveryStates.includes(previousState);

  const pressureIncreased =
    counterScore >= previousCounterScore + 1;

  const recoveryLost =
    previousWasRecovering &&
    current === "RETROCESO_ACTIVO";

  if (
    previousWasRecovering &&
    current === "RETROCESO_ACTIVO" &&
    (pressureIncreased || recoveryLost)
  ) {
    return {
      state: current,
      transition: "PRESION_CONTRARIA_REACTIVADA",
      explanation:
        "La presión contraria volvió a aumentar después de señales previas de recuperación."
    };
  }

  if (previousState === current) {
    return {
      state: current,
      transition: "SIN_CAMBIO_DE_FASE",
      explanation:
        "La fase actual se mantiene respecto a la observación anterior."
    };
  }

  // Una salida de un retroceso hacia SIN_RETROCESO se considera
  // una mejora de fase, no un retroceso de la evolución.
  const order = {
    RETROCESO_ACTIVO: 0,
    RETROCESO_EN_DESACELERACION: 1,
    RECUPERACION_INICIAL: 2,
    RECUPERACION_CONFIRMADA: 3,
    SIN_RETROCESO: 4
  };

  const previousOrder = order[previousState] ?? -1;
  const currentOrder = order[current] ?? -1;

  if (previousOrder === -1 || currentOrder === -1) {
    return {
      state: current,
      transition: "CAMBIO_DE_FASE",
      explanation:
        "La fase cambió. Se requiere otra observación para evaluar su estabilidad."
    };
  }

  const advancing = currentOrder > previousOrder;

  return {
    state: current,
    transition: advancing
      ? "AVANCE_DE_RECUPERACION"
      : "RETROCESO_EN_LA_EVOLUCION",
    explanation: advancing
      ? "La fase actual muestra avance respecto a la observación anterior."
      : "La fase actual retrocedió respecto a la observación anterior."
  };
}

function buildHistorySummary(observations) {
  const recent = observations.slice(-HISTORY_MAX_OBSERVATIONS);

  return recent.map(item => ({
    state: item.state,
    transition: item.transition,
    countertrendScore: item.countertrendScore,
    recoveryScore: item.recoveryScore,
    candleTime: item.candleTime,
    recordedAt: item.recordedAt
  }));
}

async function updateRecoveryHistory(symbol, direction, recovery, candle) {
  const config = getRedisConfiguration();

  if (!config) {
    return {
      enabled: false,
      status: "NO_CONFIGURADO",
      persistent: false,
      state: recovery.pullbackRecovery.state,
      currentSnapshot: recovery.pullbackRecovery.state,
      previousState: null,
      transition: "HISTORIAL_NO_DISPONIBLE",
      observations: 0,
      recentObservations: [],
      explanation:
        "Configura las variables de Upstash para activar el seguimiento entre consultas."
    };
  }

  const key = `dalejai:nexus:recovery:v2:${symbol}:${direction}`;

  try {
    const stored = await redisCommand(["GET", key]);

    let previous = null;

    if (stored) {
      try {
        previous = JSON.parse(stored);
      } catch {
        previous = null;
      }
    }

    const candleTime = Number(candle.time);

    // Evitar duplicar una observación de la misma vela cerrada.
    if (
      previous &&
      Number(previous.lastCandleTime) === candleTime
    ) {
      const recent = Array.isArray(previous.recentObservations)
        ? previous.recentObservations
        : [];

      return {
        enabled: true,
        status: "ACTIVO",
        persistent: true,
        state: previous.state,
        currentSnapshot: recovery.pullbackRecovery.state,
        previousState: previous.previousState || null,
        transition: "MISMA_VELA_SIN_NUEVA_OBSERVACION",
        transitionExplanation:
          "Esta consulta corresponde a la misma vela cerrada. No se incrementó el contador.",
        observations: previous.observations || 1,
        countertrendScore: previous.countertrendScore,
        recoveryScore: previous.recoveryScore,
        lastCandleTime: previous.lastCandleTime,
        lastUpdated: previous.lastUpdated,
        recentObservations: buildHistorySummary(recent),
        description: getHistoryPhaseDescription(previous.state),
        ttlSeconds: HISTORY_TTL_SECONDS
      };
    }

    const currentState = recovery.pullbackRecovery.state;

    const movement = classifyHistoricalMovement(
      previous,
      currentState,
      recovery.countertrend.score
    );

    const oldObservations =
      previous && Array.isArray(previous.recentObservations)
        ? previous.recentObservations
        : [];

    const now = new Date().toISOString();

    const newObservation = {
      state: currentState,
      transition: movement.transition,
      countertrendScore: recovery.countertrend.score,
      recoveryScore: recovery.pullbackRecovery.score,
      candleTime,
      recordedAt: now
    };

    const recentObservations = [
      ...oldObservations,
      newObservation
    ].slice(-HISTORY_MAX_OBSERVATIONS);

    const observation = {
      symbol,
      direction,

      // Estado actual auténtico, sin reemplazarlo por una transición.
      state: currentState,
      currentSnapshot: currentState,
      previousState: previous ? previous.state : null,

      transition: movement.transition,
      transitionExplanation: movement.explanation,

      countertrendScore: recovery.countertrend.score,
      recoveryScore: recovery.pullbackRecovery.score,

      lastCandleTime: candleTime,
      observations: previous
        ? Number(previous.observations || 0) + 1
        : 1,

      recentObservations,
      lastUpdated: now
    };

    await redisCommand([
      "SET",
      key,
      JSON.stringify(observation),
      "EX",
      String(HISTORY_TTL_SECONDS)
    ]);

    return {
      enabled: true,
      status: "ACTIVO",
      persistent: true,
      state: observation.state,
      currentSnapshot: observation.currentSnapshot,
      previousState: observation.previousState,
      transition: observation.transition,
      transitionExplanation: observation.transitionExplanation,
      observations: observation.observations,
      countertrendScore: observation.countertrendScore,
      recoveryScore: observation.recoveryScore,
      lastCandleTime: observation.lastCandleTime,
      lastUpdated: observation.lastUpdated,
      recentObservations: buildHistorySummary(recentObservations),
      description: getHistoryPhaseDescription(observation.state),
      ttlSeconds: HISTORY_TTL_SECONDS
    };

  } catch (error) {
    console.error("DALEJAI RECOVERY HISTORY ERROR:", error);

    return {
      enabled: true,
      status: "ERROR",
      persistent: false,
      state: recovery.pullbackRecovery.state,
      currentSnapshot: recovery.pullbackRecovery.state,
      previousState: null,
      transition: "ERROR_DE_HISTORIAL",
      observations: 0,
      recentObservations: [],
      error: error.message,
      explanation:
        "El análisis se completó, pero no se pudo actualizar el historial persistente."
    };
  }
}

// ======================================================
// VALIDACIÓN DE CONSISTENCIA
// ======================================================

function runConsistencyChecks(result, timeframes) {
  const checks = [];

  function addCheck(name, ok, detail) {
    checks.push({ name, ok: Boolean(ok), detail });
  }

  function expectedTrend(timeframe) {
    if (
      timeframe.bullishScore >= 4 &&
      timeframe.bullishScore > timeframe.bearishScore
    ) return "ALCISTA";

    if (
      timeframe.bearishScore >= 4 &&
      timeframe.bearishScore > timeframe.bullishScore
    ) return "BAJISTA";

    return "MIXTA";
  }

  function scoreMatches(section) {
    if (!section || !Array.isArray(section.checks)) return false;

    return (
      section.checks.filter(item => item.ok).length === section.score &&
      section.checks.length === section.total
    );
  }

  const recovery = result.setupStatus.recovery;
  const direction = result.confidence.directionEvaluated;
  const bullish = direction === "CALL";

  const trend1 = expectedTrend(timeframes["1m"]);
  const trend5 = expectedTrend(timeframes["5m"]);
  const trend15 = expectedTrend(timeframes["15m"]);

  addCheck("Tendencia 1m coherente",
    timeframes["1m"].trend === trend1, trend1);

  addCheck("Tendencia 5m coherente",
    timeframes["5m"].trend === trend5, trend5);

  addCheck("Tendencia 15m coherente",
    timeframes["15m"].trend === trend15, trend15);

  const aligned = bullish
    ? trend5 === "ALCISTA" && trend15 === "ALCISTA"
    : trend5 === "BAJISTA" && trend15 === "BAJISTA";

  const opposed = bullish
    ? trend5 === "BAJISTA" && trend15 === "BAJISTA"
    : trend5 === "ALCISTA" && trend15 === "ALCISTA";

  addCheck("Temporalidades alineadas",
    recovery.higherTimeframes.aligned === aligned, String(aligned));

  addCheck("Temporalidades opuestas",
    recovery.higherTimeframes.opposed === opposed, String(opposed));

  addCheck("Puntuación de continuación",
    scoreMatches(recovery.continuation),
    "Puntuación comparada con sus comprobaciones.");

  addCheck("Puntuación de agotamiento",
    scoreMatches(recovery.exhaustion),
    "Puntuación comparada con sus comprobaciones.");

  addCheck("Puntuación de presión contraria",
    scoreMatches(recovery.countertrend),
    "Puntuación comparada con sus comprobaciones.");

  const pullback = recovery.pullbackRecovery;
  const signals = pullback.signals;
  const counterScore = recovery.countertrend.score;

  const expectedDetected = aligned && counterScore >= 1;
  const expectedScore = pullback.checks.filter(x => x.ok).length;

  const momentumImprovement =
    signals.rsiDirectional || signals.histogramDirectional;

  const deceleration =
    momentumImprovement ||
    recovery.macdGapNarrowing ||
    signals.priceDirectional ||
    signals.candleDirectional;

  const expectedConfirmed =
    expectedDetected &&
    expectedScore >= 3 &&
    signals.priceDirectional &&
    signals.candleDirectional &&
    momentumImprovement;

  let expectedPhase = "SIN_RETROCESO";

  if (expectedDetected) {
    if (expectedConfirmed) expectedPhase = "RECUPERACION_CONFIRMADA";
    else if (expectedScore >= 2) expectedPhase = "RECUPERACION_INICIAL";
    else if (deceleration) expectedPhase = "RETROCESO_EN_DESACELERACION";
    else expectedPhase = "RETROCESO_ACTIVO";
  }

  addCheck("Detección de retroceso",
    signals.pullbackDetected === expectedDetected,
    String(expectedDetected));

  addCheck("Puntuación de recuperación",
    pullback.score === expectedScore &&
    pullback.total === 4 &&
    pullback.checks.length === 4,
    `${expectedScore}/4`);

  addCheck("Clasificación de fase del retroceso",
    pullback.state === expectedPhase,
    `Esperada: ${expectedPhase}; recibida: ${pullback.state}`);

  addCheck("Recuperación confirmada",
    signals.recoveryConfirmed === expectedConfirmed,
    String(expectedConfirmed));

  addCheck("Retroceso no autoriza entradas",
    pullback.entryAuthorization === false,
    "La clasificación no modifica la autorización.");

  const expectedMarketReading = {
    REVERSIÓN_CONFIRMADA: "REVERSIÓN",
    RETROCESO: "RETROCESO TEMPORAL",
    PRESION_CONTRARIA: "PRESIÓN CONTRARIA",
    CONTINUACION: "CONTINUACIÓN",
    RECUPERACION: "RECUPERACIÓN",
    AGOTAMIENTO: "AGOTAMIENTO",
    AGOTAMIENTO_INICIAL: "AGOTAMIENTO INICIAL",
    MIXTO: "SIN_CLASIFICAR"
  };

  addCheck("Lectura de mercado",
    recovery.marketReading === expectedMarketReading[recovery.state],
    recovery.marketReading);

  addCheck("Lectura de mercado compartida",
    result.setupStatus.marketReading === recovery.marketReading,
    result.setupStatus.marketReading);

  addCheck("Dirección de recovery",
    recovery.direction === direction, direction);

  const calculatedConfidence = Math.round(
    (result.entryChecklist.confirmed / 8) * 100
  );

  addCheck("Porcentaje de criterios",
    result.confidence.score === calculatedConfidence,
    `${calculatedConfidence}%`);

  const entryConfirmed = result.entryChecklist.confirmed === 8;

  addCheck("Señal y entrada respetan ocho criterios",
    result.signal === (entryConfirmed ? direction : "ESPERAR") &&
    result.entry === (entryConfirmed ? "ENTRAR AHORA" : "NO ENTRAR"),
    `${result.entryChecklist.confirmed}/8`);

  addCheck("Contador de criterios",
    result.entryChecklist.checks.filter(x => x.ok).length ===
      result.entryChecklist.confirmed,
    String(result.entryChecklist.confirmed));

  const expectedFreshness =
    timeframes["1m"].ageSeconds <= 120 &&
    timeframes["5m"].ageSeconds <= 600 &&
    timeframes["15m"].ageSeconds <= 1800;

  addCheck("Frescura de datos",
    result.allDataFresh === expectedFreshness,
    String(expectedFreshness));

  const candleIntegrity = ["1m", "5m", "15m"].map(interval => {
    const candles = timeframes[interval].candles;
    let valid = candles.length >= 35;

    for (let i = 0; i < candles.length; i++) {
      const candle = candles[i];

      if (
        !Number.isFinite(candle.open) ||
        !Number.isFinite(candle.high) ||
        !Number.isFinite(candle.low) ||
        !Number.isFinite(candle.close) ||
        candle.high < candle.low ||
        candle.high < candle.open ||
        candle.high < candle.close ||
        candle.low > candle.open ||
        candle.low > candle.close
      ) {
        valid = false;
        break;
      }

      if (i > 0 && candle.time <= candles[i - 1].time) {
        valid = false;
        break;
      }

      if (candle.closeTime >= Date.now()) {
        valid = false;
        break;
      }
    }

    return { interval, valid, candles: candles.length };
  });

  addCheck("Integridad de velas",
    candleIntegrity.every(item => item.valid),
    candleIntegrity);

  // Validaciones adicionales del historial.
  const history = result.recoveryHistory;

  addCheck(
    "Fase histórica coincide con la fase actual",
    !history.persistent ||
      history.state === history.currentSnapshot,
    history.persistent
      ? `${history.state} / ${history.currentSnapshot}`
      : "Historial no persistente"
  );

  const recent = history.recentObservations || [];

  addCheck(
    "Historial limitado a 12 observaciones",
    recent.length <= HISTORY_MAX_OBSERVATIONS,
    `${recent.length}/${HISTORY_MAX_OBSERVATIONS}`
  );

  const uniqueCandleTimes = new Set(
    recent.map(item => item.candleTime)
  );

  addCheck(
    "Historial sin velas duplicadas",
    uniqueCandleTimes.size === recent.length,
    `${uniqueCandleTimes.size} observaciones únicas`
  );

  const passed = checks.filter(item => item.ok).length;

  return {
    status: passed === checks.length ? "CONSISTENTE" : "REVISAR",
    passed,
    total: checks.length,
    failed: checks.length - passed,
    allPassed: passed === checks.length,
    checks,
    candleIntegrity,
    note:
      "Validación de coherencia interna con datos reales de Binance. No representa una probabilidad de éxito ni modifica las señales."
  };
}

// ======================================================
// CONSTRUCCIÓN DEL ANÁLISIS
// ======================================================

function buildAnalysis(symbol, interval, duration, timeframes) {
  const a1 = timeframes["1m"];
  const a5 = timeframes["5m"];
  const a15 = timeframes["15m"];

  let direction = "CALL";

  if (a15.trend === "BAJISTA" && a5.trend === "BAJISTA") {
    direction = "PUT";
  } else if (a15.trend === "ALCISTA" && a5.trend === "ALCISTA") {
    direction = "CALL";
  } else if (a1.bearishScore > a1.bullishScore) {
    direction = "PUT";
  }

  const bullish = direction === "CALL";

  const trend15 = bullish
    ? a15.trend === "ALCISTA"
    : a15.trend === "BAJISTA";

  const trend5 = bullish
    ? a5.trend === "ALCISTA"
    : a5.trend === "BAJISTA";

  const directionalScore = bullish ? a1.bullishScore : a1.bearishScore;
  const oppositeScore = bullish ? a1.bearishScore : a1.bullishScore;

  const directionalStrength =
    directionalScore >= 4 && directionalScore > oppositeScore;

  const last = a1.last;
  const previous = a1.previous;

  const confirmingCandle = bullish
    ? last.close > last.open && last.close > previous.close
    : last.close < last.open && last.close < previous.close;

  const room = bullish
    ? a1.levels.resistance - last.close
    : last.close - a1.levels.support;

  const roomToLevel = room > a1.atr * 0.35;

  const freshness = {
    "1m": a1.ageSeconds <= 120,
    "5m": a5.ageSeconds <= 600,
    "15m": a15.ageSeconds <= 1800
  };

  const allDataFresh =
    freshness["1m"] && freshness["5m"] && freshness["15m"];

  const candleRecent = a1.ageSeconds <= 75;

  const macdDirectional = bullish
    ? a1.macd.histogram > 0
    : a1.macd.histogram < 0;

  // LOS OCHO CRITERIOS ORIGINALES SE CONSERVAN.
  const checks = [
    {
      name: "Tendencia de 15 minutos " + (bullish ? "alcista" : "bajista"),
      ok: trend15
    },
    {
      name: "Tendencia de 5 minutos " + (bullish ? "alcista" : "bajista"),
      ok: trend5
    },
    {
      name: "Fuerza direccional en 1 minuto (mínimo 4 de 5)",
      ok: directionalStrength
    },
    {
      name: "Vela de confirmación " + (bullish ? "alcista" : "bajista"),
      ok: confirmingCandle
    },
    {
      name: bullish
        ? "Espacio disponible antes de la resistencia"
        : "Espacio disponible antes del soporte",
      ok: roomToLevel
    },
    {
      name: "Datos de mercado actualizados en las tres temporalidades",
      ok: allDataFresh
    },
    {
      name: "Última vela de 1 minuto con antigüedad máxima de 75 segundos",
      ok: candleRecent
    },
    {
      name: "Histograma MACD en dirección " + (bullish ? "alcista" : "bajista"),
      ok: macdDirectional
    }
  ];

  const confirmed = checks.filter(item => item.ok).length;
  const pending = checks.filter(item => !item.ok).map(item => item.name);

  const confidenceScore = Math.round((confirmed / 8) * 100);

  let confidenceLabel = "BAJA";
  if (confidenceScore >= 75) confidenceLabel = "FUERTE";
  else if (confidenceScore >= 50) confidenceLabel = "MODERADA";

  const entryConfirmed = confirmed === 8;

  const recovery = evaluateRecovery(
    direction,
    a1,
    a1.previousRsi,
    a1.previousEMA9,
    { trend5: a5.trend, trend15: a15.trend }
  );

  const rsiStatus = a1.rsi >= 70
    ? "SOBRECOMPRA"
    : a1.rsi <= 30
      ? "SOBREVENTA"
      : "NORMAL";

  let rsiAlert = "";

  if (rsiStatus === "SOBRECOMPRA") {
    rsiAlert = "RSI en sobrecompra. Vigilar posibles retrocesos bajistas.";
  } else if (rsiStatus === "SOBREVENTA") {
    rsiAlert = "RSI en sobreventa. Vigilar posibles rebotes alcistas.";
  }

  let reason = entryConfirmed
    ? "Los ocho criterios técnicos están confirmados. La entrada cumple las condiciones evaluadas."
    : "No hay suficientes condiciones para validar el escenario.";

  if (!allDataFresh) {
    reason =
      "Hay datos desactualizados en una o más temporalidades. Esperar actualización.";
  } else if (!candleRecent && confirmed < 8) {
    reason += " Esperar una vela reciente y una nueva confirmación.";
  }

  return {
    success: true,
    provider: "Binance",
    symbol,
    interval,
    duration,

    signal: entryConfirmed ? direction : "ESPERAR",
    entry: entryConfirmed ? "ENTRAR AHORA" : "NO ENTRAR",
    reason,

    setupStatus: {
      state: entryConfirmed ? "CONFIRMADO" : "ESPERAR",
      title: entryConfirmed
        ? "ENTRADA TÉCNICAMENTE CONFIRMADA"
        : "ESCENARIO EN OBSERVACIÓN",
      direction,
      explanation: reason,
      pending,
      recovery,
      marketReading: recovery.marketReading
    },

    confidence: {
      score: confidenceScore,
      label: confidenceLabel,
      confirmed,
      total: 8,
      directionEvaluated: direction,
      meaning:
        "Porcentaje de criterios técnicos cumplidos; no representa probabilidad de ganar."
    },

    scores: {
      bullish: a1.bullishScore,
      bearish: a1.bearishScore,
      directionEvaluated: direction
    },

    indicators: {
      RSI: round(a1.rsi, 2),
      EMA9: round(a1.ema9),
      EMA21: round(a1.ema21),
      MACD: round(a1.macd.macd),
      MACDHistogram: round(a1.macd.histogram),
      ATR: round(a1.atr)
    },

    levels: {
      support: round(a1.levels.support),
      resistance: round(a1.levels.resistance)
    },

    rsiStatus,
    rsiAlert,

    entryChecklist: {
      directionEvaluated: direction,
      confirmed,
      total: 8,
      pending,
      checks
    },

    dataFreshness: {
      "1m": { ageSeconds: a1.ageSeconds, fresh: freshness["1m"] },
      "5m": { ageSeconds: a5.ageSeconds, fresh: freshness["5m"] },
      "15m": { ageSeconds: a15.ageSeconds, fresh: freshness["15m"] }
    },

    allDataFresh,

    durationAssessment: {
      duration,
      unit: "minutos",
      atr: round(a1.atr),
      assessment:
        duration === 1
          ? "Operación de muy corto plazo. Requiere confirmación inmediata."
          : duration <= 3
            ? "Duración corta. Vigilar continuidad del impulso."
            : "Duración de 5 minutos. Considerar la estabilidad de las temporalidades superiores."
    },

    multiTimeframe: {
      "1m": {
        trend: a1.trend,
        bullish: a1.bullishScore,
        bearish: a1.bearishScore,
        ageSeconds: a1.ageSeconds
      },
      "5m": {
        trend: a5.trend,
        bullish: a5.bullishScore,
        bearish: a5.bearishScore,
        ageSeconds: a5.ageSeconds
      },
      "15m": {
        trend: a15.trend,
        bullish: a15.bullishScore,
        bearish: a15.bearishScore,
        ageSeconds: a15.ageSeconds
      }
    },

    analyzedAt: new Date().toISOString()
  };
}

// ======================================================
// ENDPOINT PRINCIPAL
// ======================================================

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");

    return res.status(405).json({
      success: false,
      error: "Método no permitido. Utiliza GET."
    });
  }

  try {
    const query = req.query || {};
    const url = new URL(req.url, "http://localhost");

    const symbol = String(
      query.symbol || url.searchParams.get("symbol") || "BTCUSDT"
    ).toUpperCase();

    const requestedInterval = String(
      query.interval || url.searchParams.get("interval") || "1min"
    ).toLowerCase();

    const interval = INTERVALS[requestedInterval];

    const duration = Number(
      query.duration || url.searchParams.get("duration") || 1
    );

    const testConsistency =
      String(
        query.testConsistency ||
        url.searchParams.get("testConsistency") ||
        ""
      ) === "1";

    if (!ALLOWED_SYMBOLS.includes(symbol)) {
      return res.status(400).json({
        success: false,
        error: "Activo no permitido.",
        allowedSymbols: ALLOWED_SYMBOLS
      });
    }

    if (!interval) {
      return res.status(400).json({
        success: false,
        error: "Temporalidad no válida. Utiliza 1min, 5min o 15min."
      });
    }

    if (!DURATIONS.includes(duration)) {
      return res.status(400).json({
        success: false,
        error: "Duración no válida. Utiliza 1, 2, 3 o 5 minutos."
      });
    }

    const [candles1m, candles5m, candles15m] = await Promise.all([
      fetchCandles(symbol, "1m"),
      fetchCandles(symbol, "5m"),
      fetchCandles(symbol, "15m")
    ]);

    const timeframes = {
      "1m": analyzeTimeframe(candles1m),
      "5m": analyzeTimeframe(candles5m),
      "15m": analyzeTimeframe(candles15m)
    };

    const result = buildAnalysis(
      symbol,
      interval,
      duration,
      timeframes
    );

    result.recoveryHistory = await updateRecoveryHistory(
      symbol,
      result.confidence.directionEvaluated,
      result.setupStatus.recovery,
      timeframes["1m"].last
    );

    result.consistency = runConsistencyChecks(result, timeframes);

    if (testConsistency) {
      result.consistencyTest = {
        mode: "VALIDACIÓN EN VIVO",
        usesRealBinanceData: true,
        syntheticData: false,
        productionAnalysis: true,
        description:
          "Validación interna con datos reales de Binance. El historial persistente se informa por separado.",
        passed: result.consistency.passed,
        total: result.consistency.total,
        allPassed: result.consistency.allPassed,
        historyEnabled: result.recoveryHistory.enabled,
        historyPersistent: result.recoveryHistory.persistent
      };
    }

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json(result);

  } catch (error) {
    console.error("DALEJAI NEXUS ANALYZE ERROR:", error);

    return res.status(500).json({
      success: false,
      provider: "Binance",
      signal: "ESPERAR",
      entry: "NO ENTRAR",
      reason: "No se pudo completar el análisis del mercado.",
      error: error.message || "Error interno del servidor."
    });
  }
}
