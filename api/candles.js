
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=30");

  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Método no permitido"
    });
  }

  const { symbol = "EUR/USD", interval = "1min" } = req.query;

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

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({
      error: "Activo no permitido"
    });
  }

  if (!allowedIntervals.includes(interval)) {
    return res.status(400).json({
      error: "Temporalidad no permitida"
    });
  }

  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "Falta configurar la API Key en Vercel"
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
      `https://api.twelvedata.com/time_series?${params}`
    );

    const data = await response.json();

    if (!response.ok || data.status === "error") {
      return res.status(502).json({
        error: data.message || "Error obteniendo cotizaciones"
      });
    }

    if (!Array.isArray(data.values)) {
      return res.status(502).json({
        error: "No hay suficientes cotizaciones disponibles"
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
        close: Number(c.close),
        volume: Number(c.volume || 0)
      }))
      .filter(c =>
        Number.isFinite(c.time) &&
        [c.open, c.high, c.low, c.close].every(Number.isFinite)
      )
      .sort((a, b) => a.time - b.time);

    if (candles.length < 30) {
      return res.status(502).json({
        error: "Datos insuficientes para el análisis"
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
      error: "No se pudo conectar con el proveedor"
    });
  }
}
