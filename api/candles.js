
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

  const allowedIntervals = [
    "1min",
    "5min",
    "15min"
  ];

  const symbol = req.query.symbol || "EUR/USD";
  const interval = req.query.interval || "1min";

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Activo no permitido"
    });
  }

  if (!allowedIntervals.includes(interval)) {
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
        error: "El proveedor no devolvió velas"
      });
    }

    const candles = data.values
      .map(candle => {
        const time = Math.floor(
          new Date(
            candle.datetime.replace(" ", "T") + "Z"
          ).getTime() / 1000
        );

        return {
          time,
          open: Number(candle.open),
          high: Number(candle.high),
          low: Number(candle.low),
          close: Number(candle.close),
          volume: Number(candle.volume || 0)
        };
      })
      .filter(candle =>
        Number.isFinite(candle.time) &&
        [
          candle.open,
          candle.high,
          candle.low,
          candle.close
        ].every(Number.isFinite)
      )
      .sort((a, b) => a.time - b.time);

    if (candles.length < 30) {
      return res.status(502).json({
        success: false,
        error: "Datos insuficientes para analizar"
      });
    }

    return res.status(200).json({
      success: true,
      provider: "Twelve Data",
      symbol,
      interval,
      candles,
      updatedAt: new Date().toISOString()
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "No se pudo conectar con Twelve Data"
    });
  }
}
