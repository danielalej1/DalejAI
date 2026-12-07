
const BOT = () => process.env.TELEGRAM_BOT_TOKEN;
const SUPABASE = () => process.env.SUPABASE_URL;
const DB_KEY = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
const PRICE = 350;

async function telegram(method, body) {
  const response = await fetch(
    `https://api.telegram.org/bot${BOT()}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }
  );
  return response.json();
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).send("Method not allowed");
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (
    !secret ||
    req.headers["x-telegram-bot-api-secret-token"] !== secret
  ) {
    return res.status(401).send("Unauthorized");
  }

  try {
    const update = req.body;

    if (update.pre_checkout_query) {
      const q = update.pre_checkout_query;
      const valid =
        q.currency === "XTR" &&
        q.total_amount === PRICE &&
        q.invoice_payload.startsWith(`dalejai_${q.from.id}_`);

      await telegram("answerPreCheckoutQuery", {
        pre_checkout_query_id: q.id,
        ok: valid,
        ...(!valid && {
          error_message: "No se pudo validar el pago de DalejAI."
        })
      });

      return res.status(200).send("OK");
    }

    const message = update.message;
    const payment = message?.successful_payment;

    if (!payment) {
      return res.status(200).send("OK");
    }

    const user = message.from;

    const valid =
      payment.currency === "XTR" &&
      payment.total_amount === PRICE &&
      payment.invoice_payload.startsWith(`dalejai_${user.id}_`);

    if (!valid) {
      return res.status(400).send("Invalid payment");
    }

    const dbResponse = await fetch(
      `${SUPABASE()}/rest/v1/rpc/grant_premium`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: DB_KEY(),
          Authorization: `Bearer ${DB_KEY()}`
        },
        body: JSON.stringify({
          p_user_id: user.id,
          p_username: user.username || null,
          p_charge_id: payment.telegram_payment_charge_id,
          p_amount: payment.total_amount,
          p_payload: payment.invoice_payload
        })
      }
    );

    if (!dbResponse.ok) {
      throw new Error("Database payment registration failed");
    }

    const granted = await dbResponse.json();

    if (granted === true) {
      await telegram("sendMessage", {
        chat_id: user.id,
        text: "🎉 ¡Pago confirmado! Tu acceso a DalejAI Premium está activado por 30 días."
      });
    }

    return res.status(200).send("OK");

  } catch (error) {
    return res.status(500).send("Webhook error");
  }
};
