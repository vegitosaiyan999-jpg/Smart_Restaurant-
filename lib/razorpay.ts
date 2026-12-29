export function razorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      process.env.RAZORPAY_WEBHOOK_SECRET,
  );
}

function authHeader(): string {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay keys are not configured");
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

export type RazorpayQr = {
  id: string;
  image_url: string;
  status: string;
  close_by?: number;
  payment_amount?: number;
};

/** Creates a single-use, fixed-amount UPI QR through Razorpay's QR Codes API. */
export async function createRazorpayQr(input: {
  amountPaise: number;
  restaurantName: string;
  description: string;
  notes: Record<string, string>;
  expiresInSeconds?: number;
}): Promise<RazorpayQr> {
  const response = await fetch("https://api.razorpay.com/v1/qr_codes", {
    method: "POST",
    headers: {
      authorization: authHeader(),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      type: "upi_qr",
      name: input.restaurantName.slice(0, 50),
      usage: "single_use",
      fixed_amount: true,
      payment_amount: input.amountPaise,
      description: input.description,
      close_by: Math.floor(Date.now() / 1000) + (input.expiresInSeconds ?? 1800),
      notes: input.notes,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json()) as RazorpayQr & {
    error?: { description?: string; reason?: string };
  };
  if (!response.ok || !payload.id) {
    throw new Error(
      payload.error?.description ??
        payload.error?.reason ??
        `Razorpay returned HTTP ${response.status}`,
    );
  }
  return payload;
}
