
module.exports = async (req, res) => {
  try {
    // Solo permitir solicitudes GET
    if (req.method !== "GET") {
      return res.status(405).json({
        success: false,
        error: "Method not allowed"
      });
    }

    // Comprobar la clave de configuración
    const setupKey = req.query.key;
    const savedKey = process.env.WEBHOOK_SETUP_KEY;

    if (!setupKey || !savedKey || setupKey !== savedKey) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized"
      });
    }

    // Obtener variables necesarias
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

    if (!token || !secret) {
      return res.status(500).json({
        success: false,
        error: "Missing Telegram environment variables"
      });
    }

    // Registrar el webhook en Telegram
    const response = await fetch(
      `https://api.telegram.org/bot${token}/setWebhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          url: "https://dalejai.vercel.app/api/webhook",
          secret_token: secret,
          allowed_updates: [
            "message",
            "pre_checkout_query"
          ]
        })
      }
    );

    const result = await response.json();

    if (!result.ok) {
      return res.status(502).json({
        success: false,
        error: "Telegram rejected the webhook",
        details: result.description
      });
    }

    return res.status(200).json({
      success: true,
      message: "DalejAI webhook configured successfully"
    });

  } catch (error) {
    console.error("SET WEBHOOK ERROR:", error);

    return res.status(500).json({
      success: false,
      error: "Internal server error"
    });
  }
};
