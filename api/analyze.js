
function evaluateRecovery(direction, a1, previousRsi, previousEMA9) {
  const bullish = direction === "CALL";
  const last = a1.last;
  const previous = a1.previousCandle;
  const macd = a1.macd;

  const rsiDirectional = bullish
    ? a1.rsi > previousRsi
    : a1.rsi < previousRsi;

  const histogramDirectional = bullish
    ? macd.histogram > macd.previousHistogram
    : macd.histogram < macd.previousHistogram;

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

  const candleDirectional = bullish
    ? last.close > last.open && last.close > previous.close
    : last.close < last.open && last.close < previous.close;

  const candleOpposite = bullish
    ? last.close < last.open && last.close < previous.close
    : last.close > last.open && last.close > previous.close;

  const macdCrossOpposite = bullish
    ? macd.crossDown
    : macd.crossUp;

  const emaCrossOpposite = bullish
    ? last.close < a1.ema9 && previous.close >= previousEMA9
    : last.close > a1.ema9 && previous.close <= previousEMA9;

  // Cinco criterios de continuación del escenario.
  const continuationChecks = [
    {
      name: bullish ? "RSI avanzando al alza" : "RSI avanzando a la baja",
      ok: rsiDirectional
    },
    {
      name: bullish ? "Histograma MACD fortaleciéndose al alza" : "Histograma MACD fortaleciéndose a la baja",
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
      name: bullish ? "Vela de continuación alcista" : "Vela de continuación bajista",
      ok: candleDirectional
    }
  ];

  // Cinco criterios de agotamiento del movimiento.
  const exhaustionChecks = [
    {
      name: "RSI perdiendo fuerza direccional",
      ok: !rsiDirectional
    },
    {
      name: "Histograma perdiendo fuerza direccional",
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

  // Cinco criterios de movimiento contrario confirmado.
  const countertrendChecks = [
    {
      name: "RSI moviéndose en dirección contraria",
      ok: !rsiDirectional
    },
    {
      name: "Histograma MACD moviéndose en dirección contraria",
      ok: !histogramDirectional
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

  // Sobrecompra y sobreventa son independientes de CALL o PUT.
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

  if (countertrendScore >= 3) {
    state = "REBOTE_CONTRARIO";
    title = "MOVIMIENTO CONTRARIO EN DESARROLLO";
    explanation =
      "Se acumulan señales de movimiento contrario al escenario evaluado. Esperar confirmación antes de cambiar de dirección.";
  } else if (exhaustionScore >= 3) {
    state = "AGOTAMIENTO";
    title = "POSIBLE AGOTAMIENTO";
    explanation =
      "El impulso está perdiendo fuerza. Esto no confirma por sí solo una reversión.";
  } else if (continuationScore >= 3 && countertrendScore <= 1) {
    state = "CONTINUACION";
    title = "CONTINUACIÓN DEL IMPULSO";
    explanation =
      "Los indicadores muestran continuidad en la dirección evaluada.";
  } else if (exhaustionScore >= 2) {
    state = "AGOTAMIENTO_INICIAL";
    title = "INDICIOS DE AGOTAMIENTO";
    explanation =
      "Algunos indicadores comienzan a perder fuerza. Todavía no hay confirmación de reversión.";
  }

  let warning =
    "Evaluación informativa. No autoriza entradas ni sustituye los ocho criterios técnicos.";

  if (rsiStatus === "SOBREVENTA") {
    warning +=
      " RSI en sobreventa: existe riesgo de rebote alcista, incluso si el impulso actual es bajista.";
  } else if (rsiStatus === "SOBRECOMPRA") {
    warning +=
      " RSI en sobrecompra: existe riesgo de retroceso bajista, incluso si el impulso actual es alcista.";
  }

  return {
    direction,
    state,
    title,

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

    checks: continuationChecks,

    rsi: round(a1.rsi, 4),
    previousRsi: round(previousRsi, 4),
    rsiStatus,
    rsiExtreme,

    macdMomentum: macd.momentum,
    histogramDirectional,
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
