
function evaluateRecovery(direction, a1, previousRsi, previousEMA9) {
  const bullish = direction === "CALL";

  if (direction !== "CALL" && direction !== "PUT") {
    throw new Error("Dirección inválida: debe ser CALL o PUT.");
  }

  const last = a1?.last;
  const previous = a1?.previousCandle;
  const macd = a1?.macd;

  const requiredValues = [
    a1?.rsi,
    previousRsi,
    a1?.ema9,
    previousEMA9,
    last?.open,
    last?.close,
    previous?.close,
    macd?.macd,
    macd?.signal,
    macd?.previousMACD,
    macd?.previousSignal,
    macd?.histogram,
    macd?.previousHistogram
  ];

  if (!requiredValues.every(Number.isFinite)) {
    throw new Error("Datos insuficientes para evaluar la recuperación.");
  }

  // 01. Dirección del RSI
  const rsiDirectional = bullish
    ? a1.rsi > previousRsi
    : a1.rsi < previousRsi;

  const rsiOpposite = bullish
    ? a1.rsi < previousRsi
    : a1.rsi > previousRsi;

  // 02. Dirección del histograma MACD
  const histogramDirectional = bullish
    ? macd.histogram > macd.previousHistogram
    : macd.histogram < macd.previousHistogram;

  const histogramOpposite = bullish
    ? macd.histogram < macd.previousHistogram
    : macd.histogram > macd.previousHistogram;

  // 03. Separación MACD
  const macdGapNow = Math.abs(macd.macd - macd.signal);

  const macdGapBefore = Math.abs(
    macd.previousMACD - macd.previousSignal
  );

  // La separación debe favorecer la dirección evaluada.
  const directionalGapNow = bullish
    ? macd.macd - macd.signal
    : macd.signal - macd.macd;

  const directionalGapBefore = bullish
    ? macd.previousMACD - macd.previousSignal
    : macd.previousSignal - macd.previousMACD;

  const macdGapWidening =
    directionalGapNow > directionalGapBefore &&
    directionalGapNow > 0 &&
    directionalGapBefore > 0;

  const macdGapNarrowing = macdGapNow < macdGapBefore;

  // 04. Posición del precio respecto a EMA9
  const priceDirectional = bullish
    ? last.close > a1.ema9
    : last.close < a1.ema9;

  const priceOpposite = bullish
    ? last.close < a1.ema9
    : last.close > a1.ema9;

  // 05. Confirmación mediante velas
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

  // 06. Cruces contrarios
  const macdCrossOpposite = bullish
    ? macd.crossDown === true
    : macd.crossUp === true;

  const emaCrossOpposite = bullish
    ? last.close < a1.ema9 &&
      previous.close >= previousEMA9
    : last.close > a1.ema9 &&
      previous.close <= previousEMA9;

  // 07. Continuación
  const continuationChecks = [
    {
      name: bullish ? "RSI avanzando al alza" : "RSI avanzando a la baja",
      ok: rsiDirectional
    },
    {
      name: "Histograma MACD fortaleciéndose",
      ok: histogramDirectional
    },
    {
      name: "Separación MACD favorable aumentando",
      ok: macdGapWidening
    },
    {
      name: bullish ? "Precio sobre EMA9" : "Precio bajo EMA9",
      ok: priceDirectional
    },
    {
      name: "Vela de continuación confirmada",
      ok: candleDirectional
    }
  ];

  // 08. Agotamiento
  const exhaustionChecks = [
    {
      name: "RSI perdiendo fuerza direccional",
      ok: rsiOpposite
    },
    {
      name: "Histograma MACD perdiendo fuerza",
      ok: histogramOpposite
    },
    {
      name: "Separación MACD reduciéndose",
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

  // 09. Movimiento contrario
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

  // 10. Puntuaciones
  const continuationScore =
    continuationChecks.filter(x => x.ok).length;

  const exhaustionScore =
    exhaustionChecks.filter(x => x.ok).length;

  const countertrendScore =
    countertrendChecks.filter(x => x.ok).length;

  // 11. Estado RSI
  const rsiExtreme = a1.rsi >= 70 || a1.rsi <= 30;

  const rsiStatus = a1.rsi >= 70
    ? "SOBRECOMPRA"
    : a1.rsi <= 30
      ? "SOBREVENTA"
      : "NORMAL";

  // 12. Clasificación del movimiento
  let state = "MIXTO";
  let title = "MOVIMIENTO MIXTO";

  let explanation =
    "Los indicadores no muestran una condición dominante.";

  if (countertrendScore >= 3) {
    state = "REBOTE_CONTRARIO";
    title = "MOVIMIENTO CONTRARIO EN DESARROLLO";

    explanation =
      "Existen varias confirmaciones de movimiento contrario. Esperar validación adicional antes de cambiar de dirección.";

  } else if (
    exhaustionScore >= 3 &&
    continuationScore <= 2
  ) {
    state = "AGOTAMIENTO";
    title = "POSIBLE AGOTAMIENTO";

    explanation =
      "El impulso está perdiendo fuerza. Todavía no existe confirmación suficiente de reversión.";

  } else if (
    continuationScore >= 3 &&
    countertrendScore <= 1
  ) {
    state = "CONTINUACION";
    title = "CONTINUACIÓN DEL IMPULSO";

    explanation =
      "Los indicadores muestran condiciones favorables para continuar en la dirección evaluada.";

  } else if (exhaustionScore >= 2) {
    state = "AGOTAMIENTO_INICIAL";
    title = "INDICIOS DE AGOTAMIENTO";

    explanation =
      "Algunos indicadores muestran pérdida de fuerza. Esperar nuevas confirmaciones.";
  }

  // 13. Advertencias
  let warning =
    "Evaluación informativa. No autoriza entradas ni sustituye los ocho criterios técnicos.";

  if (rsiStatus === "SOBREVENTA") {
    warning +=
      " RSI en sobreventa: vigilar posibles rebotes alcistas.";
  } else if (rsiStatus === "SOBRECOMPRA") {
    warning +=
      " RSI en sobrecompra: vigilar posibles retrocesos bajistas.";
  }

  // 14. Resultado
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
