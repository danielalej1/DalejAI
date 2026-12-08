
const BINANCE_URL = "https://data-api.binance.vision/api/v3/klines";

const ALLOWED_SYMBOLS = [
  "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT",
  "XRPUSDT", "DOGEUSDT", "ADAUSDT", "TRXUSDT",
  "LINKUSDT", "AVAXUSDT", "LTCUSDT", "DOTUSDT"
];

const INTERVALS = {
  "1min": "1m",
  "5min": "5m",
  "15min": "15m",
  "1m": "1m",
  "5m": "5m",
  "15m": "15m"
};

const DURATIONS = [1, 2, 3, 5];

function round(value, decimals = 4) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Number(number.toFixed(decimals));
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function calculateEMA(values, period) {
  if (!values.length) return [];

  const multiplier = 2 / (period + 1);
  const result = [];
  let previous = values[0];

  result.push(previous);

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
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;

  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calculateMACD(values) {
  const ema12 = calculateEMA(values, 12);
  const ema26 = calculateEMA(values, 26);

  const macdLine = values.map((_, index) =>
    ema12[index] - ema26[index]
  );

  const signalLine = calculateEMA(macdLine, 9);

  const histogram = macdLine.map((value, index) =>
    value - signalLine[index]
  );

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

    const trueRange = Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    );

    ranges.push(trueRange);
  }

  return average(ranges.slice(-period));
}

function calculateLevels(candles) {
  const recent = candles.slice(-20);

  return {
    support: Math.min(...recent.map(candle => candle.low)),
    resistance: Math.max(...recent.map(candle => candle.high))
  };
}

async function fetchCandles(symbol, interval) {
  const url = new URL(BINANCE_URL);

  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", interval);
  url.searchParams.set("limit", "120");

  const response = await fetch(url.toString(), {
    headers: {
      Accept: "application/json"
    }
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
    .filter(candle =>
      Number.isFinite(candle.close) &&
      Number.isFinite(candle.open) &&
      Number.isFinite(candle.high) &&
      Number.isFinite(candle.low)
    );

  if (candles.length < 35) {
    throw new Error(`No hay suficientes velas cerradas para ${interval}.`);
  }

  return candles;
}

function analyzeTimeframe(candles) {
  const closes = candles.map(candle => candle.close);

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
  const histogramChange =
    macd.histogram - macd.previousHistogram;

  const rsiDirectional = bullish
    ? rsiChange > 0
    : rsiChange < 0;

  const rsiOpposite = bullish
    ? rsiChange < 0
    : rsiChange > 0;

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

  const macdGapBefore = Math.abs(
    macd.previousMACD - macd.previousSignal
  );

  const macdGapWidening = macdGapNow > macdGapBefore;
  const macdGapNarrowing = macdGapNow < macdGapBefore;

  const priceDirectional = bullish
    ? last.close > a1.ema9
    : last.close < a1.ema9;

  const priceOpposite = bullish
    ? last.close < a1.ema9
    : last.close > a1.ema9;

  const emaCrossOpposite = bullish
    ? last.close < a1.ema9 &&
      previous.close >= previousEMA9
    : last.close > a1.ema9 &&
      previous.close <= previousEMA9;

  const candleDirectional = bullish
    ? last.close > last.open &&
      last.close > previous.close
    : last.close < last.open &&
      last.close < previous.close;

  const candleOpposite = bullish
    ? last.close < last.open &&
      last.close < previous.close
    : last.close > last.open &&
      last.close > previous.close;

  const macdCrossOpposite = bullish
    ? macd.crossDown
    : macd.crossUp;

  const continuationChecks = [
    {
      name: bullish ? "RSI avanzando al alza" : "RSI avanzando a la baja",
      ok: rsiDirectional
    },
    {
      name: "Histograma MACD mejorando en dirección evaluada",
      ok: histogramDirectional
    },
    {
      name: "Separación MACD aumentando",
      ok: macdGapWidening
    },
    {
      name: bullish ? "Precio sobre EMA9" : "Precio bajo EMA9",
      ok: priceDirectional
    },
    {
      name: bullish
        ? "Vela de continuación alcista"
        : "Vela de continuación bajista",
      ok: candleDirectional
    }
  ];

  const exhaustionChecks = [
    {
      name: "RSI sin avance direccional",
      ok: !rsiDirectional
    },
    {
      name: "Histograma MACD sin avance direccional",
      ok: !histogramDirectional
    },
    {
      name: "Líneas MACD acercándose",
      ok: macdGapNarrowing
    },
    {
      name: "Precio en el lado contrario de EMA9",
      ok: priceOpposite
    },
    {
      name: "Vela contraria al escenario",
      ok: candleOpposite
    }
  ];

  const countertrendChecks = [
    {
      name: "RSI moviéndose en dirección contraria",
      ok: rsiOpposite
    },
    {
      name: "Histograma MACD moviéndose en dirección contraria",
      ok: histogramOpposite
    },
    {
      name: "Cruce MACD contrario",
      ok: macdCrossOpposite
    },
    {
      name: "Cruce del precio contra EMA9",
      ok: emaCrossOpposite
    },
    {
      name: "Vela de reversión contraria",
      ok: candleOpposite
    }
  ];

  const continuationScore =
    continuationChecks.filter(item => item.ok).length;

  const exhaustionScore =
    exhaustionChecks.filter(item => item.ok).length;

  const countertrendScore =
    countertrendChecks.filter(item => item.ok).length;

  // --------------------------------------------------
  // DETECCIÓN AVANZADA DE LAS FASES DEL RETROCESO
  // --------------------------------------------------

  const pullbackDetected =
    higherTimeframesAligned && countertrendScore >= 1;

  const pullbackRecoveryChecks = [
    {
      name: bullish
        ? "Precio recuperó EMA9 al alza"
        : "Precio recuperó EMA9 a la baja",
      ok: priceDirectional
    },
    {
      name: bullish
        ? "Vela confirma recuperación alcista"
        : "Vela confirma recuperación bajista",
      ok: candleDirectional
    },
    {
      name: bullish
        ? "RSI comienza a mejorar al alza"
        : "RSI comienza a mejorar a la baja",
      ok: rsiDirectional
    },
    {
      name: bullish
        ? "Histograma MACD comienza a mejorar al alza"
        : "Histograma MACD comienza a mejorar a la baja",
      ok: histogramDirectional
    }
  ];

  const pullbackRecoveryScore =
    pullbackRecoveryChecks.filter(item => item.ok).length;

  const confirmedMomentumImprovement =
    rsiDirectional || histogramDirectional;

  const decelerationEvidence =
    rsiDirectional ||
    histogramDirectional ||
    macdGapNarrowing ||
    priceDirectional ||
    candleDirectional;

  const recoveryConfirmed =
    pullbackDetected &&
    pullbackRecoveryScore >= 3 &&
    priceDirectional &&
    candleDirectional &&
    confirmedMomentumImprovement;

  let pullbackRecoveryState = "SIN_RETROCESO";
  let pullbackRecoveryTitle = "SIN RETROCESO IDENTIFICADO";

  let pullbackRecoveryExplanation =
    "No se detecta presión contraria suficiente dentro de una tendencia superior alineada.";

  if (pullbackDetected) {
    if (recoveryConfirmed) {
      pullbackRecoveryState = "RECUPERACION_CONFIRMADA";

      pullbackRecoveryTitle = bullish
        ? "RECUPERACIÓN ALCISTA CONFIRMADA"
        : "RECUPERACIÓN BAJISTA CONFIRMADA";

      pullbackRecoveryExplanation =
        "El precio recuperó EMA9, la vela confirma el movimiento y el RSI o el histograma MACD mejora en la dirección evaluada. La recuperación está respaldada por varias señales, pero no autoriza por sí sola una entrada.";

    } else if (pullbackRecoveryScore >= 2) {
      pullbackRecoveryState = "RECUPERACION_INICIAL";

      pullbackRecoveryTitle = bullish
        ? "PRIMERAS SEÑALES DE RECUPERACIÓN ALCISTA"
        : "PRIMERAS SEÑALES DE RECUPERACIÓN BAJISTA";

      pullbackRecoveryExplanation =
        "Se observan al menos dos señales favorables de recuperación. Todavía falta una confirmación más sólida del precio, de la vela y del impulso.";

    } else if (decelerationEvidence) {
      pullbackRecoveryState = "RETROCESO_EN_DESACELERACION";

      pullbackRecoveryTitle = bullish
        ? "RETROCESO BAJISTA PERDIENDO FUERZA"
        : "RETROCESO ALCISTA PERDIENDO FUERZA";

      pullbackRecoveryExplanation =
        "La presión contraria empieza a perder fuerza: aparece alguna señal de mejora en el impulso, el precio o la vela. Todavía no hay suficientes confirmaciones para afirmar que el retroceso terminó.";

    } else {
      pullbackRecoveryState = "RETROCESO_ACTIVO";

      pullbackRecoveryTitle = bullish
        ? "RETROCESO BAJISTA TODAVÍA ACTIVO"
        : "RETROCESO ALCISTA TODAVÍA ACTIVO";

      pullbackRecoveryExplanation =
        "La presión contraria continúa y todavía no aparecen señales suficientes de desaceleración. No anticipar el final del retroceso.";
    }
  }

  const pullbackRecovery = {
    state: pullbackRecoveryState,
    title: pullbackRecoveryTitle,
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

    explanation: pullbackRecoveryExplanation,

    entryAuthorization: false,

    note:
      "Clasificación informativa de las fases del retroceso. No modifica ni sustituye los ocho criterios originales de entrada."
  };

  // --------------------------------------------------
  // CLASIFICACIÓN GENERAL DEL MOVIMIENTO
  // --------------------------------------------------

  const rsiExtreme = a1.rsi >= 70 || a1.rsi <= 30;

  const rsiStatus = a1.rsi >= 70
    ? "SOBRECOMPRA"
    : a1.rsi <= 30
      ? "SOBREVENTA"
      : "NORMAL";

  let state = "MIXTO";
  let title = "MOVIMIENTO MIXTO";
  let explanation =
    "Los indicadores no muestran una condición dominante.";

  let marketReading = "SIN_CLASIFICAR";

  if (
    countertrendScore >= 4 &&
    higherTimeframesOpposed
  ) {
    state = "REVERSIÓN_CONFIRMADA";
    title = "REVERSIÓN RESPALDADA POR TEMPORALIDADES SUPERIORES";
    marketReading = "REVERSIÓN";

    explanation =
      "Cuatro o más señales contrarias aparecen en 1 minuto y las tendencias de 5 y 15 minutos también respaldan la dirección opuesta. Hay confirmación técnica multitemporal, aunque no garantiza continuidad del movimiento.";

  } else if (
    higherTimeframesAligned &&
    countertrendScore >= 3
  ) {
    state = "RETROCESO";
    title = bullish
      ? "RETROCESO BAJISTA EN TENDENCIA ALCISTA"
      : "RETROCESO ALCISTA EN TENDENCIA BAJISTA";

    marketReading = "RETROCESO TEMPORAL";

    explanation =
      "El minuto presenta varias señales contrarias, pero las tendencias de 5 y 15 minutos siguen alineadas con la dirección principal. Se clasifica como retroceso temporal y no como reversión confirmada.";

  } else if (
    higherTimeframesAligned &&
    countertrendScore >= 1
  ) {
    state = "PRESION_CONTRARIA";
    title = "PRESIÓN CONTRARIA DE CORTO PLAZO";
    marketReading = "PRESIÓN CONTRARIA";

    explanation =
      "Aparecen señales contrarias en el minuto, mientras 5 y 15 minutos mantienen la dirección principal. Vigilar si la presión se convierte en un retroceso más profundo.";

  } else if (
    countertrendScore >= 4 &&
    !higherTimeframesAligned
  ) {
    state = "PRESION_CONTRARIA";
    title = "PRESIÓN CONTRARIA SIN CONFIRMACIÓN MULTITEMPORAL";
    marketReading = "PRESIÓN CONTRARIA";

    explanation =
      "El minuto muestra señales contrarias importantes, pero las temporalidades superiores no confirman conjuntamente una reversión. No clasificar todavía como cambio de tendencia confirmado.";

  } else if (
    continuationScore >= 3 &&
    countertrendScore <= 1 &&
    macdAligned
  ) {
    state = "CONTINUACION";
    title = bullish
      ? "CONTINUACIÓN ALCISTA"
      : "CONTINUACIÓN BAJISTA";

    marketReading = "CONTINUACIÓN";

    explanation =
      "Los indicadores muestran continuidad del impulso y el histograma MACD está alineado con la dirección evaluada. Esto no sustituye los ocho criterios de entrada.";

  } else if (
    continuationScore >= 2 &&
    histogramDirectional &&
    macdOppositeSide &&
    countertrendScore <= 1
  ) {
    state = "RECUPERACION";
    title = bullish
      ? "RECUPERACIÓN ALCISTA EN DESARROLLO"
      : "RECUPERACIÓN BAJISTA EN DESARROLLO";

    marketReading = "RECUPERACIÓN";

    explanation =
      "El impulso comienza a mejorar en la dirección evaluada, pero el MACD todavía no está alineado. Esperar confirmación.";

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

    explanation =
      "Algunos indicadores comienzan a perder fuerza. Todavía no hay confirmación de reversión.";
  }

  let warning =
    "Evaluación informativa. No autoriza entradas ni sustituye los ocho criterios técnicos.";

  if (rsiStatus === "SOBREVENTA") {
    warning +=
      " RSI en sobreventa: vigilar posibles rebotes alcistas.";
  } else if (rsiStatus === "SOBRECOMPRA") {
    warning +=
      " RSI en sobrecompra: vigilar posibles retrocesos bajistas.";
  }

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
    rsiExtreme,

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

/*
 * VALIDACIÓN DE CONSISTENCIA
 *
 * Revisa el resultado real de Binance.
 * No cambia señales, puntuaciones ni criterios de entrada.
 */

function runConsistencyChecks(result, timeframes) {
  const checks = [];

  function addCheck(name, ok, detail) {
    checks.push({
      name,
      ok: Boolean(ok),
      detail
    });
  }

  function expectedTrend(timeframe) {
    if (
      timeframe.bullishScore >= 4 &&
      timeframe.bullishScore > timeframe.bearishScore
    ) {
      return "ALCISTA";
    }

    if (
      timeframe.bearishScore >= 4 &&
      timeframe.bearishScore > timeframe.bullishScore
    ) {
      return "BAJISTA";
    }

    return "MIXTA";
  }

  function scoreMatches(section) {
    if (!section || !Array.isArray(section.checks)) return false;

    const calculated = section.checks.filter(item => item.ok).length;

    return (
      calculated === section.score &&
      section.checks.length === section.total
    );
  }

  const recovery = result.setupStatus.recovery;
  const direction = result.confidence.directionEvaluated;
  const bullish = direction === "CALL";

  const trend1Expected = expectedTrend(timeframes["1m"]);
  const trend5Expected = expectedTrend(timeframes["5m"]);
  const trend15Expected = expectedTrend(timeframes["15m"]);

  addCheck(
    "Tendencia de 1m coincide con sus puntuaciones",
    timeframes["1m"].trend === trend1Expected,
    `Calculada: ${trend1Expected}; recibida: ${timeframes["1m"].trend}`
  );

  addCheck(
    "Tendencia de 5m coincide con sus puntuaciones",
    timeframes["5m"].trend === trend5Expected,
    `Calculada: ${trend5Expected}; recibida: ${timeframes["5m"].trend}`
  );

  addCheck(
    "Tendencia de 15m coincide con sus puntuaciones",
    timeframes["15m"].trend === trend15Expected,
    `Calculada: ${trend15Expected}; recibida: ${timeframes["15m"].trend}`
  );

  const aligned = bullish
    ? trend5Expected === "ALCISTA" && trend15Expected === "ALCISTA"
    : trend5Expected === "BAJISTA" && trend15Expected === "BAJISTA";

  const opposed = bullish
    ? trend5Expected === "BAJISTA" && trend15Expected === "BAJISTA"
    : trend5Expected === "ALCISTA" && trend15Expected === "ALCISTA";

  addCheck(
    "Indicador de temporalidades alineadas",
    recovery.higherTimeframes.aligned === aligned,
    `Esperado: ${aligned}; recibido: ${recovery.higherTimeframes.aligned}`
  );

  addCheck(
    "Indicador de temporalidades opuestas",
    recovery.higherTimeframes.opposed === opposed,
    `Esperado: ${opposed}; recibido: ${recovery.higherTimeframes.opposed}`
  );

  addCheck(
    "Puntuación de continuación coincide con sus señales",
    scoreMatches(recovery.continuation),
    "Compara el número de señales verdaderas con el contador publicado."
  );

  addCheck(
    "Puntuación de agotamiento coincide con sus señales",
    scoreMatches(recovery.exhaustion),
    "Compara el número de señales verdaderas con el contador publicado."
  );

  addCheck(
    "Puntuación de presión contraria coincide con sus señales",
    scoreMatches(recovery.countertrend),
    "Compara el número de señales verdaderas con el contador publicado."
  );

  const counterScore = recovery.countertrend.score;
  const continuationScore = recovery.continuation.score;
  const exhaustionScore = recovery.exhaustion.score;

  let recoveryStateValid = true;

  if (recovery.state === "REVERSIÓN_CONFIRMADA") {
    recoveryStateValid = counterScore >= 4 && opposed;
  } else if (recovery.state === "RETROCESO") {
    recoveryStateValid = aligned && counterScore >= 3;
  } else if (recovery.state === "PRESION_CONTRARIA") {
    recoveryStateValid =
      (aligned && counterScore >= 1) ||
      (counterScore >= 4 && !aligned);
  } else if (recovery.state === "CONTINUACION") {
    recoveryStateValid =
      continuationScore >= 3 &&
      counterScore <= 1 &&
      recovery.macdAligned;
  } else if (recovery.state === "RECUPERACION") {
    recoveryStateValid =
      continuationScore >= 2 &&
      recovery.histogramDirectional &&
      recovery.macdOppositeSide &&
      counterScore <= 1;
  } else if (recovery.state === "AGOTAMIENTO") {
    recoveryStateValid = exhaustionScore >= 3;
  } else if (recovery.state === "AGOTAMIENTO_INICIAL") {
    recoveryStateValid = exhaustionScore >= 2;
  }

  addCheck(
    "Clasificación de recuperación coherente",
    recoveryStateValid,
    `Estado: ${recovery.state}; presión contraria: ${counterScore}/5; alineadas: ${aligned}; opuestas: ${opposed}`
  );

  // --------------------------------------------------
  // VALIDACIÓN DE LAS CUATRO FASES DEL RETROCESO
  // --------------------------------------------------

  const pullback = recovery.pullbackRecovery;
  const signals = pullback.signals;

  const expectedPullbackDetected =
    aligned && counterScore >= 1;

  const expectedPullbackScore =
    pullback.checks.filter(item => item.ok).length;

  const expectedMomentumImprovement =
    signals.rsiDirectional || signals.histogramDirectional;

  const expectedDeceleration =
    expectedMomentumImprovement ||
    recovery.macdGapNarrowing ||
    signals.priceDirectional ||
    signals.candleDirectional;

  const expectedRecoveryConfirmed =
    expectedPullbackDetected &&
    expectedPullbackScore >= 3 &&
    signals.priceDirectional &&
    signals.candleDirectional &&
    expectedMomentumImprovement;

  let expectedPullbackState = "SIN_RETROCESO";

  if (expectedPullbackDetected) {
    if (expectedRecoveryConfirmed) {
      expectedPullbackState = "RECUPERACION_CONFIRMADA";
    } else if (expectedPullbackScore >= 2) {
      expectedPullbackState = "RECUPERACION_INICIAL";
    } else if (expectedDeceleration) {
      expectedPullbackState = "RETROCESO_EN_DESACELERACION";
    } else {
      expectedPullbackState = "RETROCESO_ACTIVO";
    }
  }

  addCheck(
    "Detección de retroceso coincide con temporalidades y presión contraria",
    signals.pullbackDetected === expectedPullbackDetected,
    `Esperado: ${expectedPullbackDetected}; recibido: ${signals.pullbackDetected}`
  );

  addCheck(
    "Puntuación de recuperación coincide con sus cuatro comprobaciones",
    pullback.score === expectedPullbackScore &&
      pullback.checks.length === 4 &&
      pullback.total === 4,
    `Esperado: ${expectedPullbackScore}/4; recibido: ${pullback.score}/${pullback.total}`
  );

  addCheck(
    "Detección de desaceleración coincide con sus señales",
    signals.decelerationEvidence === expectedDeceleration,
    `Esperado: ${expectedDeceleration}; recibido: ${signals.decelerationEvidence}`
  );

  addCheck(
    "Clasificación de las cuatro fases del retroceso",
    pullback.state === expectedPullbackState,
    `Esperado: ${expectedPullbackState}; recibido: ${pullback.state}`
  );

  addCheck(
    "Recuperación confirmada requiere precio, vela e impulso",
    signals.recoveryConfirmed === expectedRecoveryConfirmed,
    `Esperado: ${expectedRecoveryConfirmed}; recibido: ${signals.recoveryConfirmed}`
  );

  addCheck(
    "Recuperación del retroceso no autoriza entradas",
    pullback.entryAuthorization === false,
    "La clasificación del retroceso no puede autorizar una entrada."
  );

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

  addCheck(
    "Lectura de mercado coincide con el estado",
    recovery.marketReading === expectedMarketReading[recovery.state],
    `Estado: ${recovery.state}; lectura: ${recovery.marketReading}`
  );

  addCheck(
    "setupStatus y recovery comparten lectura de mercado",
    result.setupStatus.marketReading === recovery.marketReading,
    `setupStatus: ${result.setupStatus.marketReading}; recovery: ${recovery.marketReading}`
  );

  addCheck(
    "Dirección de recovery coincide con la dirección evaluada",
    recovery.direction === direction,
    `Evaluada: ${direction}; recovery: ${recovery.direction}`
  );

  const calculatedConfidence = Math.round(
    (result.entryChecklist.confirmed / 8) * 100
  );

  addCheck(
    "Porcentaje de criterios correctamente calculado",
    result.confidence.score === calculatedConfidence,
    `Esperado: ${calculatedConfidence}%; recibido: ${result.confidence.score}%`
  );

  const entryShouldBeConfirmed =
    result.entryChecklist.confirmed === 8;

  addCheck(
    "Señal y entrada respetan los ocho criterios",
    (
      result.signal === (entryShouldBeConfirmed ? direction : "ESPERAR") &&
      result.entry === (entryShouldBeConfirmed ? "ENTRAR AHORA" : "NO ENTRAR")
    ),
    `Criterios: ${result.entryChecklist.confirmed}/8; señal: ${result.signal}; entrada: ${result.entry}`
  );

  addCheck(
    "Contador de criterios coincide con las comprobaciones",
    result.entryChecklist.checks.filter(item => item.ok).length ===
      result.entryChecklist.confirmed,
    `Confirmados: ${result.entryChecklist.confirmed}; comprobaciones positivas: ${result.entryChecklist.checks.filter(item => item.ok).length}`
  );

  const expectedFreshness =
    timeframes["1m"].ageSeconds <= 120 &&
    timeframes["5m"].ageSeconds <= 600 &&
    timeframes["15m"].ageSeconds <= 1800;

  addCheck(
    "Estado de actualización coincide con la antigüedad de las velas",
    result.allDataFresh === expectedFreshness,
    `Esperado: ${expectedFreshness}; recibido: ${result.allDataFresh}`
  );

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

    return {
      interval,
      valid,
      candles: candles.length
    };
  });

  addCheck(
    "Integridad de velas cerradas y ordenadas",
    candleIntegrity.every(item => item.valid),
    candleIntegrity
      .map(item =>
        `${item.interval}: ${item.valid ? "correcto" : "revisar"} (${item.candles} velas)`
      )
      .join("; ")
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

function buildAnalysis(symbol, interval, duration, timeframes) {
  const a1 = timeframes["1m"];
  const a5 = timeframes["5m"];
  const a15 = timeframes["15m"];

  let direction = "CALL";

  if (a15.trend === "BAJISTA" && a5.trend === "BAJISTA") {
    direction = "PUT";
  } else if (
    a15.trend === "ALCISTA" &&
    a5.trend === "ALCISTA"
  ) {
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

  const directionalScore = bullish
    ? a1.bullishScore
    : a1.bearishScore;

  const oppositeScore = bullish
    ? a1.bearishScore
    : a1.bullishScore;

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
    freshness["1m"] &&
    freshness["5m"] &&
    freshness["15m"];

  const candleRecent = a1.ageSeconds <= 75;

  const macdDirectional = bullish
    ? a1.macd.histogram > 0
    : a1.macd.histogram < 0;

  // LOS OCHO CRITERIOS ORIGINALES PERMANECEN INTACTOS.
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

  if (confidenceScore >= 75) {
    confidenceLabel = "FUERTE";
  } else if (confidenceScore >= 50) {
    confidenceLabel = "MODERADA";
  }

  const entryConfirmed = confirmed === 8;

  const recovery = evaluateRecovery(
    direction,
    a1,
    a1.previousRsi,
    a1.previousEMA9,
    {
      trend5: a5.trend,
      trend15: a15.trend
    }
  );

  const rsiStatus = a1.rsi >= 70
    ? "SOBRECOMPRA"
    : a1.rsi <= 30
      ? "SOBREVENTA"
      : "NORMAL";

  let rsiAlert = "";

  if (rsiStatus === "SOBRECOMPRA") {
    rsiAlert =
      "RSI en sobrecompra. Vigilar posibles retrocesos bajistas.";
  } else if (rsiStatus === "SOBREVENTA") {
    rsiAlert =
      "RSI en sobreventa. Vigilar posibles rebotes alcistas.";
  }

  let reason = entryConfirmed
    ? "Los ocho criterios técnicos están confirmados. La entrada cumple las condiciones evaluadas."
    : "No hay suficientes condiciones para validar el escenario.";

  if (!allDataFresh) {
    reason = "Hay datos desactualizados en una o más temporalidades. Esperar actualización.";
  } else if (!candleRecent && confirmed < 8) {
    reason += " Esperar una vela reciente y una nueva confirmación.";
  }

  const durationAssessment = {
    duration,
    unit: "minutos",
    atr: round(a1.atr),
    assessment:
      duration === 1
        ? "Operación de muy corto plazo. Requiere confirmación inmediata."
        : duration <= 3
          ? "Duración corta. Vigilar continuidad del impulso."
          : "Duración de 5 minutos. Considerar la estabilidad de las temporalidades superiores."
  };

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
      meaning: "Porcentaje de criterios técnicos cumplidos; no representa probabilidad de ganar."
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
      "1m": {
        ageSeconds: a1.ageSeconds,
        fresh: freshness["1m"]
      },
      "5m": {
        ageSeconds: a5.ageSeconds,
        fresh: freshness["5m"]
      },
      "15m": {
        ageSeconds: a15.ageSeconds,
        fresh: freshness["15m"]
      }
    },

    allDataFresh,

    durationAssessment,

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

    result.consistency = runConsistencyChecks(result, timeframes);

    if (testConsistency) {
      result.consistencyTest = {
        mode: "VALIDACIÓN EN VIVO",
        usesRealBinanceData: true,
        syntheticData: false,
        productionAnalysis: true,
        description:
          "Se validó la coherencia interna del análisis utilizando las velas reales recibidas de Binance.",
        passed: result.consistency.passed,
        total: result.consistency.total,
        allPassed: result.consistency.allPassed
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
