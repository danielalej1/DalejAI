
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).send("Method not allowed");
  }

  const setupKey = req.query.key;
console.log("Clave recibida:", !!setupKey);
console.log("Clave configurada:", !!process.env.WEBHOOK_SETUP_KEY);
  if 
   console.log(
  "¿Las claves coinciden?:",
  setupKey === process.env.WEBHOOK_SETUP_KEY
); (
    !setupKey ||
    setupKey !== process.env.WEBHOOK_SETUP_KEY
  ) {
    return res.status(403).send("Unauthorized");
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (!token || !secret) {
    return res.status(500).send("Missing configuration");
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/setWebhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://dalejai.vercel.app/api/webhook",
          secret_token: secret,
          allowed_updates: ["message"]
        })
      }
    );

    const result = await response.json();

    if (!result.ok) {
      return res.status(502).json(result);
    }

    return res.status(200).json({
      success: true,
      description: "DalejAI webhook registrado"
    });

  } catch {
    return res.status(500).send("Connection error");
  }
};
