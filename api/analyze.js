
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Método no permitido"
    });
  }

  const symbols = [
    "EUR/USD", "GBP/USD", "USD/JPY",
    "AUD/USD", "USD/CAD", "EUR/GBP"
  ];

  const intervals = {
    "1min": 60,
    "5min": 300,
    "15min": 900
  };

  const symbol = req.query.symbol || "EUR/USD";
  const interval = req.query.interval || "1min";
  const seconds = intervals[interval];

  if (!symbols.includes(symbol) || !seconds) {
    return res.status(400).json({
      success: false,
      error: "Activo o temporalidad no permitidos"
    });
  }

  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      success: false,
      error: "API Key no configurada"
    });
  }

  try {
    const params = new URLSearchParams({
      symbol,
      interval,
      outputsize: "100",
      timezone: "UTC",
      apikey: apiKey
    });

    const response = await fetch(
      "https://api.twelvedata.com/time_series?" + params
    );

    const data = await response.json();

    if (!response.ok || data.status === "error") {
      return res.status(502).json({
        success: false,
        error: data.message || "Error del proveedor"
      });
    }

    if (!Array.isArray(data.values)) {
      return res.status(502).json({
        success: false,
        error: "No se recibieron velas"
      });
    }

    const candles = data.values
      .map(c => ({
        time: Math.floor(
          new Date(c.datetime.replace(" ", "T") + "Z").getTime() / 1000
        ),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close)
      }))
      .filter(c =>
        Number.isFinite(c.time) &&
        [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
        c.high >= c.low &&
        c.high >= Math.max(c.open, c.close) &&
        c.low <= Math.min(c.open, c.close)
      )
      .sort((a, b) => a.time - b.time);

    const now = Math.floor(Date.now() / 1000);

    // Solo se analizan velas que ya han cerrado.
    const closed = candles.filter(c =>
      c.time + seconds <= now
    );

    if (closed.length < 50) {
      return res.status(200).json({
        success: true,
        signal: "ESPERAR",
        entry: "NO ENTRAR",
        reason: "Se necesitan al menos 50 velas cerradas",
        candlesAvailable: closed.length
      });
    }

    const last = closed[closed.length - 1];
    const previous = closed[closed.length - 2];

    const candleCloseTime = last.time + seconds;
    const age = now - candleCloseTime;

    if (age < 0 || age > seconds * 2) {
      return res.status(200).json({
        success: true,
        signal: "ESPERAR",
        entry: "NO ENTRAR",
        reason: "Los datos están desactualizados o tienen desfase horario",
        ageSeconds: age
      });
    }

    const closes = closed.map(c => c.close);

    function ema(values, period) {
      const multiplier = 2 / (period + 1);
      let result = values[0];

      for (let i = 1; i < values.length; i++) {
        result =
          values[i] * multiplier +
          result * (1 - multiplier);
      }

      return result;
    }

    function rsi(values, period = 14) {
      let gains = 0;
      let losses = 0;

      for (let i = 1; i <= period; i++) {
        const change = values[i] - values[i - 1];
        gains += Math.max(change, 0);
        losses += Math.max(-change, 0);
      }

      let avgGain = gains / period;
      let avgLoss = losses / period;

      for (let i = period + 1; i < values.length; i++) {
        const change = values[i] - values[i - 1];

        avgGain =
          (avgGain * (period - 1) + Math.max(change, 0)) / period;

        avgLoss =
          (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
      }

      if (avgLoss === 0) return avgGain === 0 ? 50 : 100;

      const rs = avgGain / avgLoss;
      return 100 - 100 / (1 + rs);
    }

    const ema9 = ema(closes, 9);
    const ema21 = ema(closes, 21);
    const currentRsi = rsi(closes);

    // MACD 12, 26 y señal 9.
    const macdValues = [];

    for (let i = 0; i < closes.length; i++) {
      const partial = closes.slice(0, i + 1);
      macdValues.push(
        ema(partial, 12) - ema(partial, 26)
      );
    }

    const macdSignalValues = [];
    let signalValue = macdValues[0];

    for (let i = 0; i < macdValues.length; i++) {
      if (i === 0) {
        signalValue = macdValues[i];
      } else {
        signalValue =
          macdValues[i] * 0.2 + signalValue * 0.8;
      }

      macdSignalValues.push(signalValue);
    }

    const macd = macdValues[macdValues.length - 1];
    const macdHistogram =
      macd - macdSignalValues[macdSignalValues.length - 1];

    const previousHistogram =
      macdValues[macdValues.length - 2] -
      macdSignalValues[macdSignalValues.length - 2];

    // ATR simplificado para medir el movimiento reciente.
    const ranges = closed.slice(-15).map((c, i, arr) => {
      const priorClose = i === 0
        ? c.close
        : arr[i - 1].close;

      return Math.max(
        c.high - c.low,
        Math.abs(c.high - priorClose),
        Math.abs(c.low - priorClose)
      );
    });

    const atr =
      ranges.reduce((sum, value) => sum + value, 0) /
      ranges.length;

    // Soporte y resistencia de las últimas 20 velas.
    const recent = closed.slice(-20);

    const support = Math.min(...recent.map(c => c.low));
    const resistance = Math.max(...recent.map(c => c.high));

    const nearSupport =
      last.close - support <= atr * 0.25;

    const nearResistance =
      resistance - last.close <= atr * 0.25;

    // Confirmación de la vela cerrada.
    const bullishCandle =
      last.close > last.open &&
      last.close > previous.high;

    const bearishCandle =
      last.close < last.open &&
      last.close < previous.low;

    // Filtros técnicos alcistas.
    const bullishConditions = [
      ema9 > ema21,
      last.close > ema9,
      currentRsi >= 50 && currentRsi < 70,
      macdHistogram > 0,
      macdHistogram > previousHistogram,
      bullishCandle,
      !nearResistance
    ];

    // Filtros técnicos bajistas.
    const bearishConditions = [
      ema9 < ema21,
      last.close < ema9,
      currentRsi > 30 && currentRsi <= 50,
      macdHistogram < 0,
      macdHistogram < previousHistogram,
      bearishCandle,
      !nearSupport
    ];

    const bullishScore =
      bullishConditions.filter(Boolean).length;

    const bearishScore =
      bearishConditions.filter(Boolean).length;

    let signal = "ESPERAR";
    let reason = "No hay confirmaciones técnicas suficientes";

    if (currentRsi >= 70) {
      reason = "RSI en sobrecompra: evitar perseguir el movimiento alcista";
    } else if (currentRsi <= 30) {
      reason = "RSI en sobreventa: evitar perseguir el movimiento bajista";
    } else if (nearResistance && ema9 > ema21) {
      reason = "Precio demasiado cerca de una resistencia";
    } else if (nearSupport && ema9 < ema21) {
      reason = "Precio demasiado cerca de un soporte";
    } else if (bullishScore === 7) {
      signal = "CALL";
      reason = "Tendencia, impulso y vela alcista confirmados";
    } else if (bearishScore === 7) {
      signal = "PUT";
      reason = "Tendencia, impulso y vela bajista confirmados";
    }

    // La señal debe ser reciente para considerar una entrada.
    const nextCandleStart = candleCloseTime;
    const secondsSinceOpen = now - nextCandleStart;
    const entryWindow = Math.min(15, seconds * 0.2);

    let entry = "NO ENTRAR";

    if (signal === "ESPERAR") {
      entry = "ESPERAR CONFIRMACIÓN";
    } else if (
      secondsSinceOpen >= 0 &&
      secondsSinceOpen <= entryWindow
    ) {
      entry = "ENTRAR AHORA";
    } else {
      signal = "ESPERAR";
      entry = "NO ENTRAR";
      reason = "La ventana de entrada ya pasó";
    }

    return res.status(200).json({
      success: true,
      provider: "Twelve Data",
      symbol,
      interval,
      signal,
      entry,
      reason,

      scores: {
        bullish: bullishScore,
        bearish: bearishScore,
        required: 7
      },

      indicators: {
        RSI: Number(currentRsi.toFixed(2)),
        EMA9: Number(ema9.toFixed(6)),
        EMA21: Number(ema21.toFixed(6)),
        MACD: Number(macd.toFixed(8)),
        MACDHistogram: Number(macdHistogram.toFixed(8)),
        ATR: Number(atr.toFixed(8))
      },

      levels: {
        support: Number(support.toFixed(6)),
        resistance: Number(resistance.toFixed(6)),
        nearSupport,
        nearResistance
      },

      lastPrice: last.close,
      lastClosedCandle: last.time,
      ageSeconds: age,
      updatedAt: new Date().toISOString()
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "No se pudo realizar el análisis"
    });
  }
}
