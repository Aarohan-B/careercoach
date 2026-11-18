/**
 * Optional Cloudflare Turnstile token for Supabase Auth calls.
 *
 * When CAPTCHA protection is switched on in the Supabase dashboard, every
 * sign-in call (anonymous, password sign-in and sign-up, password reset) must
 * carry a token. Set NEXT_PUBLIC_TURNSTILE_SITE_KEY to the same site's key and
 * this fetches one;
 * leave it unset and it returns undefined, which is what Supabase expects with
 * CAPTCHA off. Loaded from Cloudflare's script, so no npm dependency.
 */

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () =>
      window.turnstile
        ? resolve(window.turnstile)
        : reject(new Error("Turnstile failed to load."));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile failed to load."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export async function getCaptchaToken(): Promise<string | undefined> {
  if (!SITE_KEY) return undefined;
  const turnstile = await loadTurnstile();

  // Turnstile only shows itself if it needs the visitor to interact.
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:50";
  document.body.appendChild(host);

  try {
    return await new Promise<string>((resolve, reject) => {
      const id = turnstile.render(host, {
        sitekey: SITE_KEY,
        appearance: "interaction-only",
        execution: "execute",
        callback: (token: string) => resolve(token),
        "error-callback": () => reject(new Error("CAPTCHA check failed.")),
        "expired-callback": () => reject(new Error("CAPTCHA expired.")),
      });
      turnstile.execute(id);
    });
  } finally {
    host.remove();
  }
}
