
export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Método no permitido"
    });
  }

  const symbol = req.query.symbol || "EUR/USD";
  const selectedInterval = req.query.interval || "1min";
  const duration = Number(req.query.duration || 1);

  const allowedSymbols = [
    "EUR/USD", "GBP/USD", "USD/JPY",
    "AUD/USD", "USD/CAD", "EUR/GBP"
  ];

  const intervals = ["1min", "5min", "15min"];
  const secondsByInterval = {
    "1min": 60,
    "5min": 300,
    "15min": 900
  };

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Símbolo no permitido"
    });
  }

  if (!intervals.includes(selectedInterval)) {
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

  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      success: false,
      error: "Falta configurar TWELVE_DATA_API_KEY"
    });
  }

  try {
    const results = await Promise.all(
      intervals.map(interval =>
        getMarketData(symbol, interval, apiKey)
      )
    );

    const markets = {};

    for (let i = 0; i < intervals.length; i++) {
      markets[intervals[i]] = analyzeCandles(
        results[i],
        secondsByInterval[intervals[i]]
      );
    }

    const one = markets["1min"];
    const five = markets["5min"];
    const fifteen = markets["15min"];

    const bullishTrend =
      fifteen.trend === "ALCISTA" &&
      five.trend === "ALCISTA";

    const bearishTrend =
      fifteen.trend === "BAJISTA" &&
      five.trend === "BAJISTA";

    const bullishEntry =
      one.trend === "ALCISTA" &&
      one.bullishScore >= 5 &&
      one.bullishScore > one.bearishScore &&
      one.bullishCandle;

    const bearishEntry =
      one.trend === "BAJISTA" &&
      one.bearishScore >= 5 &&
      one.bearishScore > one.bullishScore &&
      one.bearishCandle;

    const bullishBlocked =
      one.nearResistance || five.nearResistance;

    const bearishBlocked =
      one.nearSupport || five.nearSupport;

    const freshness = {};

    for (const interval of intervals) {
      const market = markets[interval];
      const maximumAge = secondsByInterval[interval] * 2;

      freshness[interval] = {
        ageSeconds: market.ageSeconds,
        maximumAgeSeconds: maximumAge,
        fresh: market.ageSeconds <= maximumAge,
        status: market.ageSeconds <= maximumAge
          ? "ACTUALIZADO"
          : "ATRASADO"
      };
    }

    const allDataFresh = intervals.every(
      interval => freshness[interval].fresh
    );

    let signal = "ESPERAR";
    let entry = "ESPERAR CONFIRMACIÓN";
    let reason = "Las temporalidades todavía no coinciden";

    if (!allDataFresh) {
      reason = "Datos desactualizados: no se permite generar una entrada";
    } else if (
      bullishTrend &&
      bullishEntry &&
      !bullishBlocked
    ) {
      signal = "CALL";
      reason = "Tendencia alcista confirmada en 15, 5 y 1 minuto";
    } else if (
      bearishTrend &&
      bearishEntry &&
      !bearishBlocked
    ) {
      signal = "PUT";
      reason = "Tendencia bajista confirmada en 15, 5 y 1 minuto";
    } else if (
      fifteen.trend !== "MIXTA" &&
      five.trend !== "MIXTA" &&
      fifteen.trend !== five.trend
    ) {
      reason = "Las temporalidades de 15 y 5 minutos se contradicen";
    } else if (bullishTrend && bullishBlocked) {
      reason = "Tendencia alcista, pero el precio está cerca de una resistencia";
    } else if (bearishTrend && bearishBlocked) {
      reason = "Tendencia bajista, pero el precio está cerca de un soporte";
    } else if (bullishTrend && one.trend !== "ALCISTA") {
      reason = "Las temporalidades mayores son alcistas, pero 1 minuto no confirma";
    } else if (bearishTrend && one.trend !== "BAJISTA") {
      reason = "Las temporalidades mayores son bajistas, pero 1 minuto no confirma";
    } else if (bullishTrend && !bullishEntry) {
      reason = "Tendencia alcista, esperando confirmación de entrada en 1 minuto";
    } else if (bearishTrend && !bearishEntry) {
      reason = "Tendencia bajista, esperando confirmación de entrada en 1 minuto";
    }

    const entryWindowSeconds = 15;

    if (signal !== "ESPERAR") {
      if (one.ageSeconds <= entryWindowSeconds) {
        entry = "ENTRAR AHORA";
      } else {
        signal = "ESPERAR";
        entry = "ESPERAR CONFIRMACIÓN";
        reason = "La confirmación de entrada en 1 minuto ya pasó";
      }
    }

    const durationAssessment = {
      minutes: duration,
      confirmationTimeframe: "1min",
      contextTimeframes: ["5min", "15min"],
      entryWindowSeconds,
      description:
        duration === 1
          ? "Vencimiento de 1 minuto: exige confirmación reciente y alineación multitemporal."
          : duration <= 3
            ? "Vencimiento de 2 a 3 minutos: exige confirmación en 1 minuto y tendencia alineada en 5 y 15 minutos."
            : "Vencimiento de 5 minutos: exige confirmación en 1 minuto y tendencia alineada en 5 y 15 minutos."
    };

    const selected = markets[selectedInterval];

    return res.status(200).json({
      success: true,
      provider: "Twelve Data",
      symbol,
      interval: selectedInterval,
      durationMinutes: duration,

      signal,
      entry,
      reason,

      scores: {
        bullish: selected.bullishScore,
        bearish: selected.bearishScore,
        required: 5
      },

      indicators: {
        RSI: selected.RSI,
        EMA9: selected.EMA9,
        EMA21: selected.EMA21,
        MACD: selected.MACD,
        MACDHistogram: selected.MACDHistogram,
        ATR: selected.ATR
      },

      levels: {
        support: selected.support,
        resistance: selected.resistance,
        nearSupport: selected.nearSupport,
        nearResistance: selected.nearResistance
      },

      lastPrice: selected.lastPrice,
      lastClosedCandle: selected.lastClosedCandle,
      ageSeconds: selected.ageSeconds,
      updatedAt: new Date().toISOString(),

      dataFreshness: freshness,
      allDataFresh,
      durationAssessment,

      multiTimeframe: {
        "1min": {
          trend: one.trend,
          bullish: one.bullishScore,
          bearish: one.bearishScore,
          nearResistance: one.nearResistance,
          nearSupport: one.nearSupport,
          ageSeconds: one.ageSeconds
        },
        "5min": {
          trend: five.trend,
          bullish: five.bullishScore,
          bearish: five.bearishScore,
          nearResistance: five.nearResistance,
          nearSupport: five.nearSupport,
          ageSeconds: five.ageSeconds
        },
        "15min": {
          trend: fifteen.trend,
          bullish: fifteen.bullishScore,
          bearish: fifteen.bearishScore,
          nearResistance: fifteen.nearResistance,
          nearSupport: fifteen.nearSupport,
          ageSeconds: fifteen.ageSeconds
        }
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || "Error al analizar el mercado"
    });
  }
}

async function getMarketData(symbol, interval, apiKey) {
  const url = new URL(
    "https://api.twelvedata.com/time_series"
  );

  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", interval);
  url.searchParams.set("outputsize", "100");
  url.searchParams.set("timezone", "UTC");
  url.searchParams.set("apikey", apiKey);

  const response = await fetch(url.toString());

  if (!response.ok) {
    throw new Error(
      "Error consultando Twelve Data: " + response.status
    );
  }

  const data = await response.json();

  if (!data.values || !Array.isArray(data.values)) {
    throw new Error(
      data.message || data.code || "Twelve Data no devolvió velas"
    );
  }

  return data.values
    .map(candle => ({
      time: Math.floor(
        new Date(
          candle.datetime.replace(" ", "T") + "Z"
        ).getTime() / 1000
      ),
      open: Number(candle.open),
      high: Number(candle.high),
      low: Number(candle.low),
      close: Number(candle.close)
    }))
    .filter(candle =>
      Number.isFinite(candle.time) &&
      Number.isFinite(candle.open) &&
      Number.isFinite(candle.high) &&
      Number.isFinite(candle.low) &&
      Number.isFinite(candle.close)
    )
    .sort((a, b) => a.time - b.time);
}

function calculateEMA(values, period) {
  if (values.length < period) return [];

  const multiplier = 2 / (period + 1);
  const result = [];

  let ema = values
    .slice(0, period)
    .reduce((sum, value) => sum + value, 0) / period;

  result[period - 1] = ema;

  for (let i = period; i < values.length; i++) {
    ema = (values[i] - ema) * multiplier + ema;
    result[i] = ema;
  }

  return result;
}

function calculateRSI(values, period = 14) {
  if (values.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];

    if (change > 0) gains += change;
    else losses += Math.abs(change);
  }

  let averageGain = gains / period;
  let averageLoss = losses / period;

  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    averageGain =
      (averageGain * (period - 1) + Math.max(change, 0)) / period;

    averageLoss =
      (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }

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

    ranges.push(
      Math.max(
        current.high - current.low,
        Math.abs(current.high - previous.close),
        Math.abs(current.low - previous.close)
      )
    );
  }

  const recent = ranges.slice(-period);

  return recent.reduce((sum, value) => sum + value, 0) /
    recent.length;
}

function analyzeCandles(allCandles, seconds) {
  const now = Math.floor(Date.now() / 1000);

  const candles = allCandles.filter(
    candle => candle.time + seconds <= now
  );

  if (candles.length < 50) {
    throw new Error(
      "No hay suficientes velas cerradas para analizar"
    );
  }

  const closes = candles.map(c => c.close);

  const ema9Series = calculateEMA(closes, 9);
  const ema21Series = calculateEMA(closes, 21);
  const macdFast = calculateEMA(closes, 12);
  const macdSlow = calculateEMA(closes, 26);

  const macdSeries = closes.map((value, index) => {
    if (
      macdFast[index] === undefined ||
      macdSlow[index] === undefined
    ) return null;

    return macdFast[index] - macdSlow[index];
  });

  const validMacd = macdSeries.filter(
    value => value !== null
  );

  const signalSeries = calculateEMA(validMacd, 9);

  const macd = validMacd[validMacd.length - 1];
  const macdSignal = signalSeries[signalSeries.length - 1];
  const previousMacdSignal =
    signalSeries[signalSeries.length - 2];

  const histogram = macd - macdSignal;

  const previousHistogram =
    validMacd[validMacd.length - 2] - previousMacdSignal;

  const rsi = calculateRSI(closes);
  const atr = calculateATR(candles);

  const ema9 = ema9Series[ema9Series.length - 1];
  const ema21 = ema21Series[ema21Series.length - 1];

  const last = candles[candles.length - 1];
  const previous = candles[candles.length - 2];
  const recent = candles.slice(-20);

  const support = Math.min(...recent.map(c => c.low));
  const resistance = Math.max(...recent.map(c => c.high));

  const nearSupport =
    atr !== null &&
    last.close - support <= atr * 0.25;

  const nearResistance =
    atr !== null &&
    resistance - last.close <= atr * 0.25;

  const bullishCandle =
    last.close > last.open &&
    last.close > previous.high;

  const bearishCandle =
    last.close < last.open &&
    last.close < previous.low;

  const bullishConditions = [
    ema9 > ema21,
    last.close > ema9,
    rsi >= 50 && rsi <= 70,
    histogram > 0,
    histogram > previousHistogram,
    bullishCandle,
    !nearResistance
  ];

  const bearishConditions = [
    ema9 < ema21,
    last.close < ema9,
    rsi >= 30 && rsi <= 50,
    histogram < 0,
    histogram < previousHistogram,
    bearishCandle,
    !nearSupport
  ];

  const bullishScore = bullishConditions.filter(Boolean).length;
  const bearishScore = bearishConditions.filter(Boolean).length;

  let trend = "MIXTA";

  if (ema9 > ema21 && last.close > ema9) {
    trend = "ALCISTA";
  } else if (ema9 < ema21 && last.close < ema9) {
    trend = "BAJISTA";
  }

  const ageSeconds = Math.max(
    0,
    now - (last.time + seconds)
  );

  return {
    trend,
    bullishScore,
    bearishScore,
    bullishCandle,
    bearishCandle,
    RSI: Number(rsi.toFixed(2)),
    EMA9: Number(ema9.toFixed(6)),
    EMA21: Number(ema21.toFixed(6)),
    MACD: Number(macd.toFixed(8)),
    MACDHistogram: Number(histogram.toFixed(8)),
    ATR: Number(atr.toFixed(6)),
    support: Number(support.toFixed(6)),
    resistance: Number(resistance.toFixed(6)),
    nearSupport,
    nearResistance,
    lastPrice: last.close,
    lastClosedCandle: last.time,
    ageSeconds
  };
}
