
const crypto = require("crypto");

const SUBSCRIPTION_PRICE = 350;
const SUBSCRIPTION_PERIOD = 2592000; // 30 días

function validateTelegramData(initData, token) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");

  if (!hash) return null;

  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(token)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const valid =
    hash.length === calculatedHash.length &&
    crypto.timingSafeEqual(
      Buffer.from(hash),
      Buffer.from(calculatedHash)
    );

  if (!valid) return null;

  const authDate = Number(params.get("auth_date"));

  if (!authDate || Date.now() / 1000 - authDate > 86400) {
    return null;
  }

  try {
    return JSON.parse(params.get("user"));
  } catch {
    return null;
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido" });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;

  if (!token) {
    return res.status(500).json({ error: "Falta configurar el bot" });
  }

  const initData = req.body?.initData;

  if (!initData) {
    return res.status(400).json({ error: "Faltan datos de Telegram" });
  }

  const user = validateTelegramData(initData, token);

  if (!user) {
    return res.status(403).json({ error: "Datos de Telegram inválidos" });
  }

  const payload = `dalejai_${user.id}_${Date.now()}`;

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/createInvoiceLink`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "DalejAI Premium",
          description: "Suscripción Premium por 30 días",
          payload,
          provider_token: "",
          currency: "XTR",
          prices: [
            {
              label: "DalejAI Premium mensual",
              amount: SUBSCRIPTION_PRICE
            }
          ],
          subscription_period: SUBSCRIPTION_PERIOD
        })
      }
    );

    const result = await response.json();

    if (!result.ok) {
      return res.status(502).json({
        error: "Telegram no pudo crear la factura"
      });
    }

    return res.status(200).json({
      invoice_url: result.result,
      price: SUBSCRIPTION_PRICE,
      currency: "XTR"
    });

  } catch (error) {
    return res.status(500).json({
      error: "Error al conectar con Telegram"
    });
  }
};
