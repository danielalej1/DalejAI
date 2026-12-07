
const ALLOWED_SYMBOLS = new Set([
  "BTCUSDT",
  "ETHUSDT",
  "BNBUSDT",
  "SOLUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "ADAUSDT",
  "TRXUSDT",
  "LINKUSDT",
  "AVAXUSDT",
  "LTCUSDT",
  "DOTUSDT"
]);

const INTERVALS = {
  "1min": "1m",
  "5min": "5m",
  "15min": "15m",
  "1m": "1m",
  "5m": "5m",
  "15m": "15m"
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=2, stale-while-revalidate=3");

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Método no permitido"
    });
  }

  const rawSymbol = String(req.query.symbol || "BTCUSDT")
    .toUpperCase()
    .replace("/", "")
    .trim();

  const symbol = rawSymbol;
  const requestedInterval = String(req.query.interval || "1min");
  const interval = INTERVALS[requestedInterval];

  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Criptomoneda no permitida",
      allowedSymbols: [...ALLOWED_SYMBOLS]
    });
  }

  if (!interval) {
    return res.status(400).json({
      success: false,
      error: "Temporalidad no permitida"
    });
  }

  try {
    const url = new URL("https://api.binance.com/api/v3/klines");
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval);
    url.searchParams.set("limit", "100");

    const response = await fetch(url.toString());

    if (!response.ok) {
      const details = await response.text();
      throw new Error(`Binance HTTP ${response.status}: ${details}`);
    }

    const data = await response.json();

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error("Binance no devolvió velas");
    }

    const candles = data.map(candle => ({
      time: Math.floor(Number(candle[0]) / 1000),
      open: Number(candle[1]),
      high: Number(candle[2]),
      low: Number(candle[3]),
      close: Number(candle[4]),
      volume: Number(candle[5]),
      closeTime: Number(candle[6]),
      isClosed: Number(candle[6]) < Date.now()
    }));

    return res.status(200).json({
      success: true,
      provider: "Binance",
      symbol,
      interval,
      count: candles.length,
      updatedAt: new Date().toISOString(),
      candles
    });

  } catch (error) {
    console.error("Binance candles error:", error);

    return res.status(502).json({
      success: false,
      provider: "Binance",
      error: error.message || "Error consultando Binance"
    });
  }
}
