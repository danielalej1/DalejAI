
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Método no permitido"
    });
  }

  const allowedSymbols = [
    "EUR/USD",
    "GBP/USD",
    "USD/JPY",
    "AUD/USD",
    "USD/CAD",
    "EUR/GBP"
  ];

  const allowedIntervals = {
    "1min": 60,
    "5min": 300,
    "15min": 900
  };

  const symbol = req.query.symbol || "EUR/USD";
  const interval = req.query.interval || "1min";

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Activo no permitido"
    });
  }

  if (!allowedIntervals[interval]) {
    return res.status(400).json({
      success: false,
      error: "Temporalidad no permitida"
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
        error: "No hay datos disponibles"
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
        [c.open, c.high, c.low, c.close].every(Number.isFinite)
      )
      .sort((a, b) => a.time - b.time);

    const now = Math.floor(Date.now() / 1000);
    const seconds = allowedIntervals[interval];

    // Utilizar únicamente velas completamente cerradas.
    const closed = candles.filter(c =>
      c.time + seconds <= now
    );

    if (closed.length < 35) {
      return res.status(200).json({
        success: true,
        signal: "ESPERAR",
        entry: "NO ENTRAR",
        reason: "Datos insuficientes o velas todavía abiertas",
        candlesAvailable: closed.length
      });
    }

    const latest = closed[closed.length - 1];
    const age = now - (latest.time + seconds);

    if (age < 0 || age > seconds * 2 + 120) {
      return res.status(200).json({
        success: true,
        signal: "ESPERAR",
        entry: "NO ENTRAR",
        reason: "Datos desactualizados o desfase horario",
        lastCandle: latest.time,
        ageSeconds: age
      });
    }

    const closes = closed.map(c => c.close);

    function ema(values, period) {
      const multiplier = 2 / (period + 1);
      let result = values[0];

      for (let i = 1; i < values.length; i++) {
        result = values[i] * multiplier +
          result * (1 - multiplier);
      }

      return result;
    }

    function rsi(values, period = 14) {
      let gains = 0;
      let losses = 0;

      for (let i = values.length - period; i < values.length; i++) {
        const change = values[i] - values[i - 1];

        if (change > 0) gains += change;
        if (change < 0) losses -= change;
      }

      const averageGain = gains / period;
      const averageLoss = losses / period;

      if (averageLoss === 0) return 100;

      const rs = averageGain / averageLoss;

      return 100 - (100 / (1 + rs));
    }

    const ema9 = ema(closes, 9);
    const ema21 = ema(closes, 21);
    const currentRsi = rsi(closes);

    const ema12Series = [];
    const ema26Series = [];

    for (let i = 0; i < closes.length; i++) {
      ema12Series.push(ema(closes.slice(0, i + 1), 12));
      ema26Series.push(ema(closes.slice(0, i + 1), 26));
    }

    const macdLine = ema12Series.map(
      (value, i) => value - ema26Series[i]
    );

    const macdSignal = ema(macdLine, 9);

    const macdHistogram =
      macdLine[macdLine.length - 1] - macdSignal;

    const bullish =
      ema9 > ema21 &&
      latest.close > ema9 &&
      macdHistogram > 0 &&
      currentRsi >= 52 &&
      currentRsi <= 72;

    const bearish =
      ema9 < ema21 &&
      latest.close < ema9 &&
      macdHistogram < 0 &&
      currentRsi <= 48 &&
      currentRsi >= 28;

    let signal = "ESPERAR";
    let reason = "No hay suficientes confirmaciones técnicas";

    if (bullish) {
      signal = "CALL";
      reason = "Tendencia e impulso alcistas confirmados";
    }

    if (bearish) {
      signal = "PUT";
      reason = "Tendencia e impulso bajistas confirmados";
    }

    // La entrada solo se considera vigente al comienzo
    // de la vela siguiente a la vela de confirmación.
    const nextCandleStart = latest.time + seconds;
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
      reason = "La oportunidad de entrada ya pasó";
      entry = "NO ENTRAR";
    }

    return res.status(200).json({
      success: true,
      provider: "Twelve Data",
      symbol,
      interval,
      signal,
      entry,
      reason,
      indicators: {
        RSI: Number(currentRsi.toFixed(2)),
        EMA9: Number(ema9.toFixed(6)),
        EMA21: Number(ema21.toFixed(6)),
        MACD: Number(macdLine[macdLine.length - 1].toFixed(6)),
        MACDHistogram: Number(macdHistogram.toFixed(6))
      },
      lastPrice: latest.close,
      lastClosedCandle: latest.time,
      updatedAt: new Date().toISOString()
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "No se pudo realizar el análisis"
    });
  }
}
