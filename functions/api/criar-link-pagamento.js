// functions/api/criar-link-pagamento.js
// Cloudflare Pages Function → POST /api/criar-link-pagamento
// Variáveis de ambiente (opcionais, em Settings > Variables): INFINITEPAY_HANDLE (padrão "a_lux") e SITE_URL

const INFINITEPAY_URL = 'https://api.infinitepay.io/invoices/public/checkout/links';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function onRequestPost(context) {
  const { request, env } = context;
  const handle = env.INFINITEPAY_HANDLE || 'a_lux';

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Requisição inválida.' }, 400);
  }

  // 1) Valida e normaliza os itens (price sempre em centavos, inteiro)
  const raw = Array.isArray(body?.items) ? body.items : [];
  if (raw.length === 0 || raw.length > 30) {
    return json({ error: 'Sua sacola está vazia ou tem itens demais.' }, 400);
  }

  const items = [];
  for (const it of raw) {
    const quantity = Number(it?.quantity);
    const price = Math.round(Number(it?.price));
    const description = String(it?.description ?? '').trim().slice(0, 120);
    if (
      !Number.isInteger(quantity) || quantity < 1 || quantity > 20 ||
      !Number.isFinite(price) || price < 100 || price > 5_000_000 ||
      !description
    ) {
      return json({ error: 'Há um item inválido na sacola.' }, 400);
    }
    items.push({ quantity, price, description });
  }

  // 2) order_nsu único + URL de retorno (a InfinitePay acrescenta order_nsu, receipt_url, slug... na query)
  const order_nsu = `LUX-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const origin = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, '');
  const redirect_url = `${origin}/`;

  // 3) Cria o link na InfinitePay
  try {
    const res = await fetch(INFINITEPAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle, order_nsu, redirect_url, items }),
      signal: AbortSignal.timeout(15000),
    });

    const data = await res.json().catch(() => ({}));
    const url = data.url || data.checkout_url || data.link;

    if (!res.ok || typeof url !== 'string' || !url.startsWith('https://')) {
      console.error('InfinitePay respondeu com erro', res.status, JSON.stringify(data));
      return json({ error: 'Não foi possível gerar o link de pagamento. Tente novamente.' }, 502);
    }

    return json({ url, order_nsu });
  } catch (err) {
    console.error('Falha ao chamar a InfinitePay', err);
    return json({ error: 'Pagamento indisponível no momento. Tente novamente em instantes.' }, 502);
  }
}

// Qualquer outro método (GET etc.) recebe 405
export async function onRequest() {
  return json({ error: 'Método não permitido.' }, 405);
}
