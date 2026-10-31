import { withBase } from "@/lib/base-path";
type CheckoutResponse = { razorpay_payment_id: string; razorpay_order_id?: string; razorpay_subscription_id?: string; razorpay_signature: string };
type CheckoutOptions = {
  key: string; name: string; description: string; image?: string; order_id?: string; subscription_id?: string; amount?: number; currency?: string;
  prefill?: { name?: string; email?: string }; notes?: Record<string, string>; theme?: { color?: string };
  handler: (r: CheckoutResponse) => void; modal?: { ondismiss?: () => void };
};
type RazorpayCtor = new (o: CheckoutOptions) => { open: () => void; on: (ev: string, cb: (r: { error?: { description?: string } }) => void) => void };

let loading: Promise<RazorpayCtor> | null = null;

function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  if (loading) return loading;
  loading = new Promise<RazorpayCtor>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Checkout did not load")));
    s.onerror = () => { loading = null; reject(new Error("Could not load the payment window. Check your connection and try again.")); };
    document.body.appendChild(s);
  });
  return loading;
}

export type CheckoutResult = { status: "paid"; response: CheckoutResponse } | { status: "dismissed" } | { status: "failed"; message: string };

export async function openCheckout(opts: Omit<CheckoutOptions, "handler" | "modal" | "theme" | "image" | "name">): Promise<CheckoutResult> {
  const Razorpay = await loadCheckout();
  return new Promise<CheckoutResult>((resolve) => {
    let done = false;
    let lastError = "";
    const finish = (r: CheckoutResult) => { if (!done) { done = true; resolve(r); } };
    const rz = new Razorpay({
      ...opts,
      name: "Harvin",
      image: `${window.location.origin}${withBase("/harvin-logo.png")}`,
      theme: { color: "#111111" },
      handler: (response) => finish({ status: "paid", response }),
      modal: { ondismiss: () => finish(lastError ? { status: "failed", message: lastError } : { status: "dismissed" }) },
    });
    rz.on("payment.failed", (r) => { lastError = r.error?.description || "The payment failed."; });
    rz.open();
  });
}
